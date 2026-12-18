// The chat in German (texts/chat.ts): English reads as before, word for word; German says each sentence whole; the
// logic's words (the task pill, Send's title, the chips, a card's state, the regulation table's summary, a refused
// file) follow the language shown at the moment they are read; the English constants other code compares stay English.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../src/texts/chat";
import { describeChange } from "../src/studio/chat";
import { RULES_READ, RULES_VERIFIED, complianceNotes, complianceSummary, failWords } from "../src/studio/compliance";
import type { ComplianceCard } from "../src/studio/compliance";
import { chips } from "../src/studio/context";
import { REFUSED, checkFile, kindWords, pickFiles, researchBy, sizeWords } from "../src/studio/documents";
import { chatStatus } from "../src/studio/panel";
import { notStoredText } from "../src/studio/sendDraft";
import { DEFAULT_SETTINGS, settingsCardOf, settingsLineEnd } from "../src/studio/settings";
import { TALK_WORD, runningItems, sendTitle } from "../src/studio/talkBar";
import { cardStatus, lineWords, normToolCards, toolLabel } from "../src/studio/toolcard";
import { RUN_WAITS } from "../src/ui/ChangeCards";
import { PartCardView, partCardDone } from "../src/ui/PartCard";
import { SettingsLine } from "../src/ui/SettingsLine";
import { offReason } from "../src/ui/useComplyOverlay";

const en = textsIn(CHAT, "en"), de = textsIn(CHAT, "de");
const NAMES = DEFAULT_SETTINGS.names;

const inGerman = (f: () => void) => {
  try {
    setLang("de");
    f();
  } finally {
    setLang("en");
  }
};

const card = (over: Partial<ComplianceCard> = {}): ComplianceCard => ({
  id: 1,
  document: "Rules",
  subdivision: "S1",
  apartments: { total: 3, checked: 3, ids: ["F1-01", "F1-02", "F1-03"], leftOut: [], kept: [{ apartment: "F1-03", why: "" }] },
  rules: [
    { rule: "1", source: "bedrooms", criterion: "c1", name: "Bedroom width", limit: "2.75 m", project: null, differs: false, checkable: true, why: null, pass: 2, fail: 1, unknown: 0, failing: [] },
    { rule: "2", source: "storage", criterion: null, name: null, limit: null, project: null, differs: false, checkable: false, why: null, pass: 0, fail: 0, unknown: 0, failing: [] },
  ],
  all: { rules: 1, pass: 2, fail: 1, unknown: 1, failing: [], notMeasured: [], locked: ["F1-02"] },
  verified: true,
  stale: false,
  ...over,
});

test("the chat's English reads as before", () => {
  assert.equal(en.changesHead(1), "1 change to the brief");
  assert.equal(en.changesHead(3), "3 changes to the brief");
  assert.equal(en.changeWhere("Criteria"), "criteria");
  assert.equal(en.allCount(9), "all 9");
  assert.equal(en.placeholder(false, false), 'Ask the studio agent, e.g. "make the 2r on floor 2 a bit wider"');
  assert.equal(en.placeholder(true, false), "The studio agent is answering: wait for it, or Stop it.");
  assert.equal(en.placeholder(false, true), "Sent: the studio agent starts");
  assert.equal(en.openChatTitle("Done."), "Open the chat: Done. (or the up arrow in the empty field)");
  assert.equal(en.openChatTitle(""), "Open the chat (or the up arrow in the empty field)");
  assert.equal(en.chipTitle("F1-02"), "F1-02\nClick to leave it out of this message");
  assert.equal(en.uploadFailedTitle("a.pdf (PDF)", ""), "a.pdf (PDF): it could not be read; it stays out of the message");
  assert.equal(en.uploadStatus("reading"), "reading…");
  assert.equal(en.uploadStatus("failed"), "failed");
  assert.equal(`${en.agentHead}${en.agentBold}`, "Studio agent");
  assert.equal(en.knowledgeTitle("Design Knowledge", "Design performance"), "The project's Design Knowledge: goals, strategies, design performance (the criteria are in step 1)");
  assert.equal(en.asks("J3", 1, "Design F1-02"), "J3 asks · Design F1-02");
  assert.equal(en.asks("J3", 2, "Design F1-02"), "J3 asks (question 2) · Design F1-02");
  assert.equal(en.optionTitle(false, false, "A"), "Choose A");
  assert.equal(en.answerPassed(["J1", "J2"]), "Your answer passed on to J1, J2; the task goes on.");
  assert.equal(en.name(NAMES, "sheet"), NAMES.sheet);
  assert.equal(en.changeHead(en.changeKind("floor_plan"), en.ruleWords("3.2")), "Change · Floor plan · rule 3.2");
  assert.equal(en.changeHead(en.changeKind("run"), null), "Change · Run");
  assert.equal(en.ruleWords("Section 4"), "Section 4");
  assert.equal(en.notApplied(null), "Not applied: it could not be applied.");
  assert.equal(en.groupHead(true, 1), "Apartment mix from a document · 1 change");
  assert.equal(en.groupHead(false, 4), "Criteria from a document · 4 changes");
  assert.equal(en.applyAllStopped(1, 3, "a run is going"), "Apply all stopped after 1 of 3: a run is going");
  assert.equal(en.notCheckedWhy(true, null), "Not checked: no check reads this line");
  assert.equal(en.notCheckedWhy(false, "no rule"), "No check in the Design Studio: no rule");
  assert.equal(en.passTitle(2, 3, 1, 1), "2 of 3 interiors in use pass, 1 fail, 1 not measured");
  assert.equal(en.ruleAloneNote("2"), "Rule 2 alone is on the plan: click it again for all rules.");
  assert.equal(en.checkedBy(RULES_READ), "Rules as the studio agent read them in the document, not verified. Checked by the Design Studio's own checks on the interiors in use. Nothing was changed.");
  assert.equal(en.checksLine("All checks passed", 12, true), "All checks passed · run on 12 designs · hide the checks");
  assert.equal(en.checksLine("All checks passed", 0, false), "All checks passed · show the checks");
  assert.equal(en.archiveHead("R2", true, null), "R2 · fixes from the archive check");
  assert.equal(en.archiveHead("R2", false, null), "R2 · add to the archive");
  assert.equal(en.lookAlike("m1", "b2"), "the look-alike by m1 for b2");
  assert.equal(en.tasksToggleTitle(true, "Tasks"), "Fold the tasks to their header");
  assert.equal(en.countAsking(2), "2 waiting for you");
  assert.equal(en.docAria(false, "U1"), "File U1");
  assert.equal(en.docKind(true, true), "research task");
  assert.equal(en.docKind(true, false), "studio agent");
  // what the page answers to the agent's commands and change cards
  assert.equal(en.uiNotInShown(["F1-01"]), "F1-01 is not in the floor plan shown");
  assert.equal(en.uiNotInShown(["F1-01", "F1-02"]), "F1-01, F1-02 are not in the floor plan shown");
  assert.equal(en.uiLookSetBut("The variants are shown."), "the look is set, but the variants are shown.");
  assert.equal(en.uiReason("A newer check stands below: that one can be shown."), "a newer check stands below: that one can be shown");
  assert.equal(en.chRunWould(["Floor", "Apartments", "Walls"], ["Walls"]), "the Run button would run Floor, Apartments and Walls now, not Walls alone: the steps have changed since this card was made");
  assert.equal(en.chStarted(["Apartments", "Walls"]), "Started: Apartments and Walls. The Run bar shows how far it is.");
  assert.equal(en.chCorridorRange(1.2, 2.4), "the corridor width goes from 1.2 to 2.4 m");
  assert.equal(en.chBuildingHas(""), "Building  has the change. Floor runs for it with the next Run.");
  assert.equal(en.chOptionsOff("The options come with the plan or the 3D view."), "the options come with the plan or the 3D view.");
  assert.equal(en.chAreasNext("2r", 45, 55, 65, "B2"), "2r has 45 / 55 / 65 m². Floor runs for building B2 with the next Run.");
  assert.equal(en.chAreasStarted("2r", 45, 55, 65, "B3", "B2"), "2r has 45 / 55 / 65 m². Building B3 started, a copy of B2: Floor, Apartments and Walls are empty until they run for it.");
  assert.equal(en.chNotInPlan(["F1-01", "F1-02"]), "F1-01 and F1-02 are not in the floor plan in use");
  assert.equal(en.chLockedAlready(["F1-01"], true), "F1-01 was locked already.");
  assert.equal(en.chLocked(["F1-01", "F1-02", "F1-03"], false), "Unlocked: F1-01, F1-02 and F1-03. Ctrl+Z undoes it.");
  assert.equal(en.chCriterionOn(false), "The criterion is off in the Design Brief.");
  assert.equal(en.chWaits("plan"), "Waits until the floor plan is taken.");
});

test("the chat's German says each sentence whole, with the glossary's words", () => {
  assert.equal(de.changesHead(1), "1 Änderung an den Vorgaben");
  assert.equal(de.changeWhere("Kriterien"), "Kriterien");
  assert.equal(`${de.agentHead}${de.agentBold}`, "Studio-Agent");
  assert.equal(de.confirm, "Bestätigen");
  assert.equal(de.dismiss, "Verwerfen");
  assert.equal(de.apply, "Übernehmen");
  assert.equal(de.asks("J3", 2, "F1-02"), "J3 fragt (Rückfrage 2) · F1-02");
  assert.deepEqual((["knowledge", "task", "tasks", "sheet", "performance", "documents"] as const).map((k) => de.name(NAMES, k)), ["Entwurfsvorgaben", "Auftrag", "Aufträge", "Auftragsblatt", "Kennwerte", "Dokumente"]);
  assert.equal(de.changeHead(de.changeKind("lock"), de.ruleWords("3.2")), "Änderung · Sperre · Regel 3.2");
  assert.equal(de.chStarted(["Wohnungen", "Wände"]), "Gestartet: Wohnungen und Wände. Die Schrittleiste zeigt den Stand.");
  assert.equal(de.chCorridorRange(1.2, 2.4), "die Flurbreite reicht von 1,2 bis 2,4 m");
  assert.equal(de.chRunWould(["Geschoss", "Wohnungen", "Wände"], ["Wände"]), "„Berechnen“ würde jetzt Geschoss, Wohnungen und Wände berechnen, nicht nur Wände: Die Schritte haben sich geändert, seit diese Karte erstellt wurde");
  assert.equal(de.chLockedAlready(["F1-01", "F1-02"], true), "F1-01 und F1-02 waren bereits gesperrt.");
  assert.equal(de.against("2.5", "2.75", "m"), "2,5 gegenüber 2,75 m");
  assert.equal(de.sizeMb(1.5), "1,5 MB");
  assert.equal(de.kindPdf(1), "PDF, 1 Seite");
  // the tools' public names stay English
  assert.match(de.summaryNoCheck, /im Design Studio\.$/);
  assert.match(de.pillFurnishingTitle(2), /^Der Furnisher möbliert 2 Wohnungen/);
});

test("the chat's logic words follow the language shown; the English constants stay English", () => {
  const pill = () => runningItems({ run: { words: "Apartments: placing 5 of 13" }, agent: { since: null }, jobs: [], furnishing: { n: 1, secs: 3 } }, 0);
  const tool = () => normToolCards([{ id: "T1", job: "J1", state: "open", ok: true, name: "hall", checks: [], serves: { file: "criteria", id: "c1", new: false, title: "**Hall share.**" }, version: 2, replaces: 1 }])[0];
  const sel = { selection: [{ apartment: "F1-02", room: null, design: "D7" }], sheet: "J3", comments: [], excluded: new Set<string>(), attached: new Set<string>(), step: "Floor", subdivision: "S2" };
  // English, as it always read
  assert.deepEqual(pill().map((x) => x.label), ["Apartments: placing 5 of 13", "Studio agent: working", "Furnishing 1"]);
  assert.equal(pill()[2].title, "The Furnisher furnishes 1 apartment after your edit");
  assert.equal(sendTitle({ running: false, sending: false, reading: false, empty: true }), "Write a message first; Enter sends it");
  assert.equal(chatStatus([], true), "agent working");
  assert.equal(notStoredText("no room"), "Not stored: no room. Your message was not sent.");
  assert.deepEqual(chips(sel, NAMES).map((c) => c.title), [
    "The step shown, Floor: the agent reads it with your message (click to leave it out)",
    "The subdivision in use, S2: the agent works on it (click to leave it out)",
    "F1-02, design D7",
    `The ${NAMES.sheet} of J3 is open`,
  ]);
  assert.equal(describeChange({ change: "text", file: "criteria", before: "a", after: "b" } as never).mark, "reworded");
  assert.equal(settingsCardOf({ id: "X1", settings: { id: "X1" } })!.text, "Changed the studio's settings (X1).");
  assert.deepEqual(settingsLineEnd({ id: "X1", text: "", undone: null, can_undo: false, undo_of: null, changed_again: [{ key: "zoom", by: "X2" }, { key: "names", by: null }] }), { undo: false, note: "changed again since (zoom by X2, names)" });
  assert.equal(cardStatus(tool()), "All checks passed; it would replace version 1 as version 2");
  assert.equal(lineWords(tool()), 'The criteria line "Hall share."');
  assert.equal(toolLabel({ from: "project tool", tool: "hall@1" }), "the project's tool hall@1");
  assert.equal(complianceSummary(card()), "2 of 3 interiors in use meet the one rule checked.");
  assert.deepEqual(complianceNotes(card()), [
    "1 rule has no check in the Design Studio and is not counted.",
    "1 interior is not measured.",
    "Locked, does not comply: F1-02. A run keeps a locked apartment as it is.",
    "Not made anew: the last run of Apartments placed no interior for F1-03, so it keeps its earlier one.",
  ]);
  assert.equal(failWords({ apartment: "F1-01", design: null, floor: 1, words: null, rooms: [{ room: "A", name: null, measured: 2.5, limit: 2.75, unit: "m", words: null }], measured: null, limit: null, unit: null }), "room 2.5 against 2.75 m");
  assert.equal(offReason(card({ stale: true })), "Made before the last change of the criteria or the interiors in use. Ask to check again.");
  assert.equal(checkFile({ name: "a.docx", size: 10 }), `a.docx: ${REFUSED}`);
  assert.equal(checkFile({ name: "a.pdf", size: 0 }), "a.pdf is empty");
  assert.deepEqual(pickFiles([{ name: "a.png", size: 5 }], 10).refused, ["a.png: at most 10 files go with one message"]);
  assert.deepEqual([kindWords({ kind: "pdf", pages: 2 }), kindWords({ kind: "picture", pages: null }), sizeWords(3 * 1024 * 1024), researchBy({ job: "J4" }, "task"), researchBy({ job: null }, "task")], ["PDF, 2 pages", "picture", "3.0 MB", "task J4", "saved by the studio agent"]);
  assert.equal(partCardDone({ state: "dismissed" } as never), "Not now.");
  assert.equal(partCardDone({ state: "done", acted: { label: "Apply", words: null } } as never), "Apply: done.");
  inGerman(() => {
    assert.deepEqual(pill().map((x) => x.label), ["Apartments: placing 5 of 13", "Studio-Agent: arbeitet", "Möblierung 1"]);
    assert.equal(sendTitle({ running: false, sending: true, reading: false, empty: false }), "Ihre Nachricht wird an den Studio-Agenten gesendet");
    assert.equal(chatStatus([], true), "Agent arbeitet");
    assert.equal(chips(sel, NAMES)[3].label, "Auftragsblatt J3");
    assert.equal(describeChange({ change: "text", file: "criteria", before: "a", after: "b" } as never).mark, "umformuliert");
    assert.equal(settingsLineEnd({ id: "X1", text: "", undone: "X2", can_undo: false, undo_of: null, changed_again: [] }).note, "rückgängig gemacht");
    assert.equal(cardStatus(tool()), "Alle Prüfungen bestanden; es würde Version 1 als Version 2 ersetzen");
    assert.equal(lineWords(tool()), "Die Zeile „Hall share.“ der Kriterien");
    assert.equal(complianceSummary(card()), "2 von 3 verwendeten Grundrissen erfüllen die eine geprüfte Regel.");
    assert.equal(complianceNotes(card())[2], "Gesperrt, erfüllt die Kriterien nicht: F1-02. Ein Durchlauf lässt eine gesperrte Wohnung unverändert.");
    assert.equal(checkFile({ name: "a.docx", size: 10 }), "a.docx: Diese Art von Datei können die Agenten noch nicht lesen; bitte als PDF oder als Bild speichern");
    assert.equal(researchBy({ job: "J4" }, "task"), "Auftrag J4");
    assert.equal(partCardDone({ state: "dismissed" } as never), "Nicht jetzt.");
  });
  // the constants other code compares
  assert.equal(TALK_WORD, "Chat");
  assert.equal(RUN_WAITS, "Apply the cards above first, or put them aside.");
  assert.equal(RULES_VERIFIED, "Rules from the copy the Design Studio holds, checked.");
  assert.equal(REFUSED, "This kind of file cannot be read by the agents yet; save it as PDF or as a picture");
  assert.equal(chatStatus([], true), "agent working");
});

test("a card and a line of the chat draw in English as before", () => {
  const part = { id: "P1", part: "windows", title: "Windows", text: null, picture_url: null, problem: null, state: "open", actions: [{ key: "apply", label: "Apply" }] } as never;
  const line = { id: "X1", text: "Names changed", undone: null, can_undo: true, undo_of: null, changed_again: [] };
  const draw = () => [renderToString(createElement(PartCardView, { card: part, busy: false, onAct: () => undefined })), renderToString(createElement(SettingsLine, { c: line, onUndo: async () => undefined }))];
  const [p, s] = draw();
  assert.match(p, />Not now<\/button>/);
  assert.match(s, /title="Put back the values X1 changed, for the whole studio"[^>]*>Undo<\/button>/);
  // a render on the server is always English (ui's `useLang` there), so the German of a component is read from its table
  assert.equal(de.notNow, "Nicht jetzt");
  assert.equal(de.putBackTitle("X1"), "Die von X1 geänderten Werte zurücksetzen, für das ganze Studio");
});
