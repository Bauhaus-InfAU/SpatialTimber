// The German of the step cards and of a run's stages (texts/steps.ts): English reads as before, German says each
// sentence whole, a sentence of the server is said by its code, and a stage is told the same in both languages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { STEPS as T } from "../src/texts/steps";
import { setServerTables } from "../src/texts/server";
import { MISSING_WORDS, NONE_COMPLIES_GROUP, NOT_A_PROOF, OUT_OF_DATE, STEPS, endedWords, failureOf, fillSummary, fillWords, notAProof, outOfDateWords, peakWords, progressWords, runHeadline, runLine, stepName, stretchedWords, NOTHING } from "../src/studio/steps";
import type { FillRun } from "../src/studio/steps";
import { apartmentsStage, floorStage, readyWords, searchWords, wallsStage, withDesigning } from "../src/studio/runStage";
import { bestWhy, flipTag, liveStart, liveWords, scoredWords } from "../src/studio/scoringLive";
import { stepWords } from "../src/studio/live";
import { keptTip, keptWords } from "../src/studio/floorKept";
import { METHOD, trialStart, trialTag, trialWith } from "../src/studio/floorTrial";
import { structureWords } from "../src/ui/useRun";
import { StepCard } from "../src/ui/StepCard";
import { StepNumbers } from "../src/ui/StepPanel";
import { DEFAULT_PIPELINE } from "../src/studio/pipeline";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };

test("the table: English as it was written in the files, German whole", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.floorTakesKept(1234), "takes the best of 1,234 floor plans");
  assert.equal(de.floorTakesKept(12500), "nimmt den besten von 12.500 Geschossgrundrissen");
  assert.equal(en.points(71.25), "71.3 pts");
  assert.equal(de.points(71.25), "71,3 Pkt.");
  assert.equal(en.firstWith(71.3, "decided by Shape (+4.6 points over S6)", 32), " first with 71.3 points, decided by Shape (+4.6 points over S6). A change re-sorts the 32 kept floor plans at once.");
  assert.equal(de.firstWith(71.3, null, 32), " liegt mit 71,3 Punkten vorn. Eine Änderung sortiert die 32 behaltenen Geschossgrundrisse sofort neu.");
  assert.deepEqual(en.candidates("S5", 3, 13, 5), ["Candidates on S5: ", "3 of 13", " apartments from the archive, 5 more near (same outline and type)"]);
  assert.deepEqual(de.candidates("S5", 3, 13, 0), ["Kandidaten für S5: ", "3 von 13", " Wohnungen aus dem Archiv"]);
  assert.deepEqual(en.tolerance(5), ["No spot may carry more than ", "5 %", " more"]);
  assert.equal(en.skippedModel("outline too large"), "Skipped: outline too large. The structure model takes at most 59.38 x 19.38 m.");
  assert.equal(de.skippedModel("Umriss zu groß"), "Übersprungen: Umriss zu groß. Das Tragwerksmodell nimmt höchstens 59,38 x 19,38 m.");
  assert.equal(en.notCarrying(12.34, 40), " of the interior wall length does not carry (12.3 of 40.0 m)");
  assert.equal(de.notCarrying(12.34, 40), " der Innenwandlänge trägt nicht (12,3 von 40,0 m)");
  assert.equal(en.limit("the start of the fill", 240000), "the server did not answer the start of the fill in 4 min; Run tries again");
  assert.equal(de.limit(de.askFill, 240000), "der Server hat den Start des Durchlaufs nicht innerhalb von 4 min beantwortet; „Berechnen“ versucht es erneut");
  assert.equal(en.noneKeepsLocked(32, ["F1-02", "F1-03"]), "none of the 32 floor plans keeps the locked apartments (F1-02, F1-03 would be cut): unlock them, or keep the floor plan in use");
  assert.equal(en.takenFirst("S5", "G1-2", 32, "decided by Shape (+4.6 points over S6)"), "S5 (G1-2) in use, the first of 32 floor plans, decided by Shape (+4.6 points over S6)");
  assert.equal(de.takenFirst("S5", "G1-2", 32, null), "S5 (G1-2) verwendet, der erste von 32 Geschossgrundrissen");
  assert.equal(en.floorLine("S5", true, 32), "S5 · first of 32 floor plans");
  assert.equal(en.floorLine("S5", true, 0), "S5 · first of the kept");
  assert.equal(en.floorLine("S5", false, 32), "S5 · chosen by you");
  assert.equal(de.floorLine("S5", false, 32), "S5 · von Ihnen gewählt");
  assert.equal(en.wallOutLine(12.5), "12.50 m of wall out");
  assert.equal(de.wallOutLine(12.5), "12,50 m Wand entfallen");
  assert.equal(en.goesOnServer(true), " The fill goes on to its end on the server, which cannot stop it; the step after it was not started.");
  assert.equal(en.runsOnServer(false), "The structure run runs on the server, which cannot stop it; it ends by itself");
  // the tools' public names and the ids stay as they are
  assert.equal(de.method("no-such-method"), "no-such-method");
});

test("the steps' names and a run's line follow the language shown", () => {
  const run = { steps: ["apartments", "interiors", "structure"] as const, arrive: "structure" as const, at: 1 };
  const ended = [{ step: "apartments" as const, ok: true, words: "S3 in use" }];
  assert.deepEqual(STEPS.map((s) => s.name), ["Building", "Floor", "Apartments", "Walls"]);
  assert.equal(runLine({ ...run, steps: [...run.steps] }, ended, "placing 5 of 13", false), "To Walls. done Floor: S3 in use · Apartments: placing 5 of 13 · Walls waits");
  assert.equal(runLine({ ...run, steps: [...run.steps] }, ended, null, true), "Stopped at Apartments; you take over here. · done Floor: S3 in use");
  assert.equal(endedWords({ step: "structure", ok: true, skipped: true, words: "outline too large" }), "Walls skipped: outline too large");
  assert.equal(outOfDateWords(null), OUT_OF_DATE);
  assert.equal(notAProof(), NOT_A_PROOF);
  assert.equal(failureOf(Object.assign(new Error("x"), { status: 404 })).words, MISSING_WORDS);
  assert.equal(peakWords({ floor: 2, where: "next to a support", value: 0.9 }), ", next to a support, floor 2");
  german(() => {
    assert.deepEqual(STEPS.map((s) => s.name), ["Gebäude", "Geschoss", "Wohnungen", "Wände"]);
    assert.equal(stepName("interiors"), "Wohnungen");
    assert.equal(runLine({ ...run, steps: [...run.steps] }, ended, null, false), "Bis Wände. Geschoss fertig: S3 in use · Wohnungen: startet · Wände wartet");
    assert.equal(runLine({ ...run, steps: [...run.steps] }, ended, null, true), "Bei Wohnungen angehalten; ab hier übernehmen Sie. · Geschoss fertig: S3 in use");
    assert.equal(runLine({ ...run, steps: [...run.steps] }, [{ step: "interiors", ok: false, words: "x" }], null, false), "Wohnungen angehalten: x");
    assert.equal(outOfDateWords(null), "veraltet: die Grundrisse wurden seit diesem Durchlauf geändert");
    assert.match(outOfDateWords("2026-12-18T14:32:00"), /^veraltet seit \d\d:\d\d: die Grundrisse wurden geändert$/);
    assert.equal(notAProof(), "Vergleich zwischen Entwürfen, kein Standsicherheitsnachweis");
    assert.equal(failureOf(Object.assign(new Error("x"), { status: 404 })).words, "Dieser Server berechnet die Schritte 3 und 4 noch nicht.");
    assert.equal(peakWords({ floor: 2, where: "at the end of a wall", value: 0.9 }), ", am Ende einer Wand, Geschoss 2");
    assert.equal(structureWords({ run: "r", current: true, result: null }), "fertig, aber der Durchlauf lieferte keine Zahlen");
    assert.equal(runHeadline("structure", NOTHING, [], new Set()), "noch kein Durchlauf");
    assert.equal(runHeadline("interiors", NOTHING, ["a", "b"], new Set(["a"])), "1 von 2 mit Grundriss");
  });
  assert.equal(runHeadline("interiors", NOTHING, ["a", "b"], new Set(["a"])), "1 of 2 filled");
  assert.equal(structureWords({ run: "r", current: true, result: null }), "done, but the run gave no numbers");
});

test("a fill in words: the counts, the groups of empty apartments, the stretched line", () => {
  const fill: FillRun = {
    run: "r1",
    apartments: [
      { apartment: "F1-01", chosen: "a", chosen_fit: "stretched" },
      { apartment: "F1-02", reason: "12 interiors of this shape, none complies", failing: [{ id: "R2", title: "Rooms at least 2.75 m wide", count: 7 }] },
      { apartment: "F1-03", reason: "" },
      { apartment: "F1-04", chosen: "b" },
    ],
    filled: 2,
    empty: 2,
    warnings: ["the second pass over the apartments was cut short because its time ran out; the choices made by then are kept"],
    warnings_codes: [{ text: "the second pass over the apartments was cut short because its time ran out; the choices made by then are kept", code: "fill.warn.reloop_cut", params: {} }],
  };
  const apts = ["F1-01", "F1-02", "F1-03", "F1-04"];
  const en = fillSummary(fill, apts, new Set(["F1-01"]));
  assert.equal(en.words, "1 of 4 apartments filled");
  assert.deepEqual(en.groups.map((g) => [g.reason, g.count]), [[NONE_COMPLIES_GROUP, 1], ["no interior chosen", 1], ["placed by the fill, its design not in use now", 1]]);
  assert.equal(en.groups[0].apartments[0].title, "12 interiors of this shape, none complies; failed most often: Rooms at least 2.75 m wide (7)");
  assert.equal(en.stretched, "1 apartment placed from stretched layouts.");
  assert.equal(fillWords(fill, 4), "2 filled, 2 left empty; 2 of 4 apartments have an interior");
  assert.equal(fillWords({ run: "r" }, 21), "all 21 apartments have an interior; nothing to fill");
  const d = stc("de");
  setServerTables({ lang: "de", sentences: d.sentences, names: { ...stc("en").names, ...d.names } });
  german(() => {
    const de = fillSummary(fill, apts, new Set(["F1-01"]));
    assert.equal(de.words, "1 von 4 Wohnungen mit Grundriss");
    assert.deepEqual(de.groups.map((g) => [g.reason, g.count, g.apartments[0].n]), [["Grundrisse dieses Zuschnitts vorhanden, keiner erfüllt die Kriterien", 1, 12], ["kein Grundriss gewählt", 1, null], ["vom Durchlauf eingesetzt, der Entwurf wird derzeit nicht verwendet", 1, null]]);
    assert.equal(de.failing, `${d.names.rule.R2} (7)`, "a rule line by stc's German name of its id");
    assert.deepEqual(de.warnings, [d.sentences["fill.warn.reloop_cut"]]);
    assert.equal(stretchedWords(fill), "1 Wohnung aus angepassten (gestreckten) Grundrissen eingesetzt.");
    assert.equal(fillWords(fill, 4), "2 eingesetzt, 2 leer geblieben; 2 von 4 Wohnungen haben einen Grundriss");
    // the progress: the server's sentence by its code, the count in German; a state without a sentence by its name
    const msg = "checking which walls can be left out";
    assert.equal(progressWords({ state: "running", stage: "thin", done: 120, total: 310, message: msg, message_code: { text: msg, code: "fill.msg.engine.thin", params: {} } }), `${d.sentences["fill.msg.engine.thin"]} 120 von 310`);
    assert.equal(progressWords({ state: "running", done: 1, total: 3, message: "something new" }), "something new 1 von 3", "no code: the English as sent");
    assert.equal(progressWords({ state: "collecting", done: 0, total: 0, message: "" }), "wird zusammengestellt");
  });
});

test("a run's stages are told the same in both languages, their words follow the language", () => {
  const facts = { solving: false, progress: null, ranking: "none" as const, options: 12, scored: { quick: 0, structure: 3, pending: 9 } };
  const fillState = (message: string, state: "collecting" | "choosing" | "placing" = "choosing") => ({ run: "r", state, done: 1, total: 4, message });
  const thin = { seq: 3, kind: "thin" as const, stage: "thin", out: 20, pieces: 52, checked: 3, total: 9 } as never;
  assert.equal(floorStage({ ...facts, solving: true })!.words, "generating the floor plans: Starting 0 %");
  assert.equal(floorStage({ ...facts, solving: true, progress: { stage: "Placing with Fragments", fraction: 0.23 } })!.words, "generating the floor plans: Placing with Fragments 23 %");
  assert.equal(floorStage({ ...facts, ranking: "best" })!.words, "structure scores: 3 of 12, the first is certain");
  assert.equal(stepWords(thin), "pieces out: 20 of 52 (3 of 9 checked)");
  assert.equal(searchWords({ stage: "improve", round: 2, rounds: 5, shafts: 8, shafts_first: 9, gain: { shafts: -1, stability: -0.03 } }), "improve, round 2 of 5: the last swap 1 shaft fewer, stability -3 % (8 shafts, 9 at the start)");
  assert.equal(readyWords({ key: "k", ready: true, comply: 1249, total: 1711, computed: false, seconds: 0.12 } as never), "archive ready for this brief: 1,249 of 1,711 comply (stored, read in 0.1 s)");
  assert.equal(withDesigning({ kind: "idle", sub: "s", title: "Every step is current" }, ["F1-01"]).title, "Every step is current. F1-01 is being designed by an agent; once a design is put in use, the steps after it are out of date and run on your press");
  german(() => {
    assert.equal(floorStage({ ...facts, solving: true })!.words, "Geschossgrundrisse werden generiert: Start 0 %");
    assert.equal(floorStage({ ...facts, ranking: "ranked" })!.words, "alle 12 bewertet: der erste wird übernommen");
    // the played run's words are German; the stage is still found
    const live = stepWords(thin);
    assert.equal(live, "Wandabschnitte entfallen: 20 von 52 (3 von 9 geprüft)");
    assert.equal(wallsStage({ run: "r", state: "running", stage: "thin", done: 1, total: 2, message: "" }, live)!.id, "walls-out");
    assert.equal(wallsStage({ run: "r", state: "running", stage: "thin", done: 1, total: 2, message: "" }, stepWords({ seq: 4, kind: "thin", stage: "thin", metres: [12.5, 40] } as never))!.words, "Wände entfallen: 12,5 von 40,0 m");
    assert.equal(wallsStage({ run: "r", state: "running", stage: "thin", done: 1, total: 2, message: "" }, null)!.words, "die Last an jeder Stelle mit allen Wänden");
    const swap = stepWords({ seq: 5, kind: "swap", stage: "reloop", storey: 0, unit: "u1", apartment: "F1-02", from: "a", to: "b", words: "second pass: apartment 4 of 12, round 2 of 3", load: null } as never);
    assert.equal(swap, "zweiter Durchlauf, Wohnung 4 von 12: F1-02 erhält einen anderen Grundriss");
    assert.equal(apartmentsStage(fillState("x"), null, swap)!.id, "apt-improve");
    assert.equal(apartmentsStage(fillState("second pass over the apartments"), null, null)!.id, "apt-improve", "the server's English tells the stage");
    assert.equal(apartmentsStage(fillState("loading the structural model"), null, null)!.words, "Tragwerksmodell wird geladen");
    assert.equal(apartmentsStage(fillState("", "placing"), null, null)!.words, "die Grundrisse werden eingesetzt");
    assert.equal(searchWords({ stage: "improve", round: 2, rounds: 5, shafts: 8, shafts_first: 9, gain: { shafts: -1, stability: -0.03 } }), "Verbesserung, Runde 2 von 5: letzter Tausch 1 Schacht weniger, Stabilität -3 % (8 Schächte, 9 am Anfang)");
    assert.equal(searchWords({ stage: "done", shafts: 1 }), "Suche abgeschlossen: 1 Schacht");
    assert.equal(readyWords({ key: "k", ready: true, comply: 1249, total: 12500, computed: true, seconds: 1.25 } as never), "Archiv für diese Vorgaben bereit: 1249 von 12.500 erfüllen die Kriterien (jetzt in 1,3 s geprüft, für den nächsten Durchlauf behalten)");
    const b = withDesigning({ kind: "idle", sub: "s", title: "Alle Schritte sind aktuell" }, ["F1-01", "F1-02"]);
    assert.equal(b.sub, "F1-01, F1-02 werden entworfen");
    assert.equal(b.title, "Alle Schritte sind aktuell. F1-01 und F1-02 werden von einem Agenten entworfen; sobald ein Entwurf verwendet wird, sind die Schritte danach veraltet und werden auf Ihren Klick berechnet");
  });
});

test("Floor's scoring and candidates on the plan", () => {
  const l = { ...liveStart(["G1-1", "G1-2"]), counts: { briefs: 2, furnishable: 1, shape: 0, structure: 0 } };
  const trial = trialWith(trialStart<{ units: readonly unknown[] }>(), { n: 1234, total: 2000, engine: "strips", f: 1, every: false, wanted: 6, layout: { units: [1, 2, 3, 4, 5] } }, 3);
  const report = { generated: 1500, kept: 32, nearCopies: 1400, overCap: 68, unclean: 1 } as never;
  assert.equal(scoredWords(l, 2, { structure: 0, pending: 0 }), "furnishable 1 of 2");
  assert.equal(liveWords(l)!.words, "scoring furnishable on the archive: 1 of 2");
  assert.equal(flipTag("G1-2", "shape 1 of 2", { of: 125, why: "G1-2: 71.3 points" }), "G1-2 · the best of 125 · 71.3 points");
  assert.equal(bestWhy("G1-2", new Map(), ["G1-2"], new Map()), "G1-2: the first of the rank");
  assert.equal(trialTag(trial, 1), "Floor 2 · candidate 1,234 · Fragments · 5 of 6 apartments");
  assert.equal(trialTag(trial, 0), "Floor 1 · waiting for its first candidate");
  assert.equal(keptWords(1), "1 floor plan");
  assert.equal(keptTip(report), "The generator made 1,500 floor plans and kept 32; dropped 1,400 as near copies of a better one and 68 over its limit. 1 of the kept still show a shape defect.");
  assert.equal(METHOD.freeform, "Apartments-first");
  german(() => {
    assert.equal(scoredWords(l, 2, { structure: 0, pending: 0 }), "Möblierbarkeit 1 von 2");
    assert.equal(liveWords(l)!.words, "Möblierbarkeit wird mit dem Archiv bewertet: 1 von 2");
    const why = bestWhy("G1-2", new Map(), ["G1-2"], new Map([["G1-2", { total: 71.25, parts: {} }]]) as never);
    assert.equal(why, "G1-2: 71,3 Punkte");
    assert.equal(flipTag("G1-2", "", { of: 125, why }), "G1-2 · der beste von 125 · 71,3 Punkte");
    assert.equal(trialTag(trial, 1), "Geschoss 2 · Kandidat 1234 · Fragmente · 5 von 6 Wohnungen");
    assert.equal(trialTag(trial, null), "Geschoss 2 · Kandidat 1234 · Fragmente · 5 von 6 Wohnungen");
    assert.equal(trialTag(trialStart(), null), "wartet auf den ersten Kandidaten");
    assert.equal(keptWords(32), "32 Geschossgrundrisse");
    assert.equal(keptTip(report), "Der Generator hat 1500 Geschossgrundrisse erstellt und 32 behalten; verworfen: 1400 als nahe Kopien eines besseren und 68 über seiner Obergrenze. 1 der behaltenen zeigt noch einen Mangel im Zuschnitt.");
    assert.deepEqual([METHOD.freeform, METHOD.strips], ["Wohnungen zuerst", "Fragmente"]);
  });
});

test("the cards and the step's numbers drawn in German carry none of their English", () => {
  const facts = { floor: { kept: 32, first: { name: "S5", points: { total: 71.25, parts: {} } }, decided: null }, apartments: { ready: { key: "k", ready: true, comply: 1249, total: 12500, unchecked: ["a"] }, checking: false, candidates: { exact: 3, near: 5, of: 13, name: "S5" }, placeLines: {} } } as never;
  const card = (step: "floor" | "apartments" | "walls") => renderToStaticMarkup(createElement(StepCard, { step, settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, sources: ["archive", "generated"] } }, set: () => {}, onClose: () => {}, ...(facts as object) } as never));
  const panel = (step: "interiors" | "structure") => renderToStaticMarkup(createElement(StepNumbers, { step, ctl: { data: NOTHING, busy: null, note: null }, apartments: [], inUse: new Set<string>(), switches: { light: false, util: false }, onSwitch: () => {}, onSelectApartment: () => {} }));
  assert.match(card("floor"), /<span class="kick">Step 1<\/span><b>Floor<\/b><span class="c4s">takes the best of 32 floor plans<\/span>/);
  assert.match(card("floor"), /<b>S5<\/b> first with 71.3 points\. A change re-sorts the 32 kept floor plans at once\./);
  assert.match(card("walls"), /No spot may carry more than <b>5 %<\/b> more/);
  assert.match(panel("interiors"), /aria-label="Interiors"[\s\S]*<p class="sn-sp-quiet">No fill yet\.<\/p>/);
  assert.match(panel("structure"), /No structure run yet\.[\s\S]*<\/span> walls that do not carry[\s\S]*<\/span> utilisation/);
  // In German: the card's frame and Floor's body read the language at the moment they are drawn. The parts that read it
  // with ui's hook (the mixer, the lock line, Apartments' and Walls' bodies, the step's numbers) are drawn in English by
  // a static render, whatever the language (ui's `useLang` gives "en" to a render without a browser), so their German
  // is checked in the table above and not here.
  german(() => {
    const fl = card("floor");
    assert.match(fl, /aria-label="Einstellungen: Geschoss"><header class="c4h"><span class="kick">Schritt 1<\/span><b>Geschoss<\/b><span class="c4s">nimmt den besten von 32 Geschossgrundrissen<\/span><button type="button" class="x" aria-label="Schließen" title="Schließen \(Esc\)">/);
    assert.match(fl, /<b>S5<\/b> liegt mit 71,3 Punkten vorn\./);
    assert.match(fl, /<b>Gleicher Grundriss in allen Geschossen<\/b>/);
    assert.match(card("walls"), /<span class="kick">Schritt 3<\/span><b>Wände<\/b><span class="c4s">nimmt die Wände heraus, die nicht tragen müssen<\/span>/);
  });
});
