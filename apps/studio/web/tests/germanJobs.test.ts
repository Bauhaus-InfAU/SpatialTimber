// The German of jobs and proposals (texts/jobs.ts): English reads as it did before the texts moved into the table, and
// German says each sentence whole. The logic's words follow the language shown at the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingGerman, setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { JOBS, fix } from "../src/texts/jobs";
import { setServerTables } from "../src/texts/server";
import { KIND_LABEL, PLACER_LABEL, STATE_LABEL, WINDOWS_CHOICES, agentLabel, agentLine, answerRequest, answerText, effortOptions, jobRow, offerNote, secondQuestion, wallsPermission, windowsNote } from "../src/studio/jobs";
import { checkChip, checkedNote, fromWords, inputsModel, lineRows, planTabs, reportRows, startText, verdictWord } from "../src/studio/sheet";
import { OUTSIDE_MIX, cameNote, cardActions, cardHead, checkWords, designWords, m2, mixWords, signed, switchItems, viewTitle } from "../src/studio/wallsProposal";
import type { JobSheet, JobView } from "../src/studio/contract";

const german = <T,>(f: () => T): T => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const job = (over: Record<string, unknown> = {}): JobView =>
  ({ id: "J8", kind: "design", title: "Bedrooms to the courtyard", apartments: [{ id: "F2-03", start: "new" }], summary: "", suggested: { agent: "claude-code", model: "fable", effort: "high" }, agent: null, state: "proposed", ...over }) as unknown as JobView;
const sheet = JSON.parse(readFileSync(new URL("./fixtures/sheet_design.json", import.meta.url), "utf8")) as JobSheet;

test("the table of jobs and proposals has its German", () => {
  assert.deepEqual(missingGerman(JOBS), []);
});

test("states and kinds: English as before, German from the glossary", () => {
  assert.deepEqual(Object.entries(STATE_LABEL), [["proposed", "proposed"], ["dismissed", "dismissed"], ["waiting", "waiting"], ["working", "working"], ["reviewing", "reviewing"], ["measuring", "measuring"], ["asking", "waiting for you"], ["done", "done"], ["failed", "failed"], ["stopped", "stopped"]]);
  assert.deepEqual({ ...KIND_LABEL }, { design: "design", archive: "archive", brief: "brief", analytics: "analytics", research: "research", archive_check: "archive check", studio: "studio change" });
  assert.equal(KIND_LABEL.edit, undefined);
  assert.equal(PLACER_LABEL, "Direct placement (no AI)");
  german(() => {
    assert.deepEqual(Object.values(STATE_LABEL), ["vorgeschlagen", "verworfen", "wartend", "in Arbeit", "in Begutachtung", "wird gemessen", "wartet auf Antwort", "abgeschlossen", "fehlgeschlagen", "angehalten"]);
    assert.equal(KIND_LABEL.archive_check, "Archivprüfung");
    assert.equal(KIND_LABEL.edit, undefined);
    assert.equal(agentLabel("placer", null), "Direktes Einsetzen (ohne KI)");
    assert.equal(PLACER_LABEL, "Direct placement (no AI)");
  });
});

test("a job's card and row", () => {
  const now = Date.parse("2026-10-17T12:00:00Z");
  assert.equal(agentLine("claude-code", "opus", "high"), "Claude Opus, effort high");
  assert.deepEqual(effortOptions(job(), { key: "k", agent: "claude-code", model: "fable", label: "Claude Fable", needsConfirmation: false, efforts: ["low", "high"], defaultEffort: "low" }).map((o) => o.label), ["effort low", "effort high (proposed)"]);
  assert.equal(secondQuestion({ label: "Codex Astra" } as never, job()), 'Codex Astra uses credits that are limited and shared with other work. Start J8 "Bedrooms to the courtyard" with it?');
  const waiting = jobRow(job({ state: "waiting", position: 3 }), now);
  assert.deepEqual([waiting.queue, waiting.moneyTitle, waiting.stateLabel, waiting.kind], ["3rd in the queue", "Tokens of the step that works now; the cost as API calls comes when the step ends.", "waiting", "design"]);
  const asking = jobRow(job({ state: "asking", asking_s: 185, question: { question: "Open or closed kitchen?" } }), now);
  assert.deepEqual([asking.activity, asking.waited, asking.moneyTitle], ["asks: Open or closed kitchen?", "waited 3 min 05 s", "What this task would cost as API calls."]);
  assert.equal(jobRow(job({ state: "asking" }), now).activity, "asks: a question");
  assert.deepEqual(answerRequest({ options: [{ key: "A" }] } as never, "B", ""), { error: "There is no option B." });
  assert.deepEqual(answerRequest({ options: [{ key: "A" }] } as never, null, " "), { error: "Choose an option or write your answer." });
  assert.deepEqual(answerRequest({ options: [] } as never, null, ""), { error: "Write your answer." });
  assert.equal(answerText({ answer: { key: "B", title: "Open kitchen", text: "keep it open", at: "", via: "card" } }), 'You answered B (Open kitchen): "keep it open" on the card.');
  assert.equal(answerText({ answer: { key: null, text: "closed", at: "", via: "chat", turn: 4 } }), 'You answered "closed" in the chat (turn 4).');
  assert.equal(wallsPermission([{ id: "F2-03" }, { id: "F2-04" }]), "May move the walls between F2-03 and F2-04; their types, the building outline and the cores stay.");
  assert.equal(wallsPermission([]), "May move the walls between its apartments; their types, the building outline and the cores stay.");
  assert.equal(wallsPermission(["F2-04", "F2-01", "F2-02", "F2-06"].map((id) => ({ id }))), "May move the walls between the apartments of this task (F2-01 to F2-06); their types, the building outline and the cores stay.");
  assert.deepEqual(WINDOWS_CHOICES.map((c) => [c.value, c.label, c.title]), [
    ["ignore", "Windows: ignored, as now", "The agent designs as before; your windows are shown with their flags on its plans"],
    ["respect", "Windows: respect yours", "Each apartment's brief gets the windows you drew on its facade; the agent keeps its walls out of them"],
    ["place", "Windows: respect and suggest", "As respect, and the agent suggests windows; they come back on a card for you to apply or not"],
  ]);
  assert.equal(windowsNote({ windows: "respect", windows_because: "mind the windows" } as never), 'you said: "mind the windows"');
  assert.equal(windowsNote({ windows_dropped: true } as never), "the studio agent asked for windows without your words: ignored");
  assert.equal(offerNote({ state: "proposed", offer: { state: "asking" } } as never), "Looking in the archive first.");
  german(() => {
    assert.equal(agentLine("claude-code", "opus", "high"), "Claude Opus, Aufwand hoch");
    assert.equal(secondQuestion({ label: "Codex Astra" } as never, job()), "Codex Astra verbraucht Guthaben, das begrenzt ist und mit anderer Arbeit geteilt wird. J8 „Bedrooms to the courtyard“ damit starten?");
    const w = jobRow(job({ state: "waiting", position: 3 }), now);
    assert.deepEqual([w.queue, w.stateLabel, w.kind], ["Platz 3 in der Warteschlange", "wartend", "Entwurf"]);
    assert.equal(jobRow(job({ state: "waiting", position: 1 }), now).queue, "als Nächster in der Warteschlange");
    const a = jobRow(job({ state: "asking", asking_s: 185 }), now);
    assert.deepEqual([a.activity, a.waited, a.stateLabel, a.moneyTitle], ["fragt: eine Rückfrage", "3 min 05 s gewartet", "wartet auf Antwort", "Was dieser Auftrag als API-Aufrufe kosten würde."]);
    assert.equal(answerText({ answer: { key: "B", title: "Open kitchen", text: "keep it open", at: "", via: "chat", turn: 4 } }), "Ihre Antwort im Chat (Runde 4): B (Open kitchen): „keep it open“.");
    assert.equal(wallsPermission([{ id: "F2-03" }, { id: "F2-04" }, { id: "F2-05" }]), "Darf die Wände zwischen F2-03, F2-04 und F2-05 verschieben; ihre Typen, der Gebäudeumriss und die Kerne bleiben.");
    assert.equal(WINDOWS_CHOICES[1].label, "Fenster: Ihre berücksichtigen");
    assert.equal(windowsNote({ windows: "place", windows_because: "mind the windows" } as never), "Sie sagten: „mind the windows“");
  });
});

test("a job's sentences of the server are said by their codes", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const en = stc("en"), de = stc("de");
  for (const c of ["job.title.edit", "job.error.stopped.review", "check.words.target"]) assert.ok(en.sentences[c] && de.sentences[c], `stc's tables have changed: ${c}`);
  const title = en.sentences["job.title.edit"].replace("{apt}", "F2-03");
  const j = job({ state: "failed", title, title_code: { text: title, code: "job.title.edit", params: { apt: "F2-03" } }, error: "stopped during the review", error_code: { text: "stopped during the review", code: "job.error.stopped.review", params: {} } });
  const now = Date.now();
  assert.deepEqual([jobRow(j, now).title, jobRow(j, now).activity], [title, "stopped during the review"]);
  assert.deepEqual(checkChip({ check: "valid, target met", check_code: { text: "valid, target met", code: "check.words.target", params: {} }, valid: true, target: true }), { text: "valid, target met", tone: "ok" });
  german(() => {
    // before the tables are in: the English as sent
    assert.equal(jobRow(j, now).title, title);
    setServerTables({ lang: "de", sentences: de.sentences, names: { ...en.names, ...de.names } });
    assert.equal(jobRow(j, now).title, de.sentences["job.title.edit"].replace("{apt}", "F2-03"));
    assert.equal(jobRow(j, now).activity, de.sentences["job.error.stopped.review"]);
    assert.equal(jobRow(job({ state: "failed", error: "something of its own" }), now).activity, "something of its own");
    assert.deepEqual(checkChip({ check: "valid, target met", check_code: { text: "valid, target met", code: "check.words.target", params: {} }, valid: true, target: true }), { text: "gültig, Ziel erreicht", tone: "ok" });
  });
});

test("the sheet's model: fields, report, tabs, check, lines", () => {
  assert.deepEqual([startText("new"), startText("differ"), startText("accepted"), startText("J2/F2-03/A")], ["new", "a different idea", "adapt the accepted design", "adapt J2/F2-03/A"]);
  assert.deepEqual(planTabs(undefined).map((t) => t.label), ["Plan", "Measures", "Design report", "Review"]);
  assert.deepEqual(checkChip({ valid: true, target: false }), { text: "valid, target not met", tone: "plain" });
  assert.deepEqual([verdictWord("met"), verdictWord("not met"), verdictWord("left to judge")], ["met", "not met", "left to judge"]);
  assert.deepEqual(lineRows([{ file: "criteria", id: "x", change: "text", before: "a", after: "b" }] as never).map((r) => [r.change, r.kind]), [["reworded", "text"]]);
  assert.deepEqual([fromWords({ name: "i0", role: "adapt" }), fromWords({ name: "i0", role: "differ" }), fromWords({ name: "i0", role: "edit" })], ["starts from i0", "a different idea from i0", "you started from i0"]);
  const enFields = inputsModel(sheet).fields.map((f) => f.k), enReport = reportRows(sheet).map((r) => r.k);
  assert.ok(enFields.includes("Instructions as sent") && enFields.includes("Agent"));
  assert.ok(enReport.includes("Asked") && enReport.includes("Summary"));
  const said = { ...sheet, result: { ...sheet.result, checked: "Checked by the tools; the review asked for this job did not run." } } as JobSheet;
  assert.equal(checkedNote(said), "Checked by the tools; the review asked for this job did not run.");
  german(() => {
    assert.deepEqual([startText("new"), startText("accepted"), startText("J2/F2-03/A")], ["neu", "den übernommenen Entwurf anpassen", "J2/F2-03/A anpassen"]);
    assert.deepEqual(planTabs(undefined).map((t) => t.label), ["Grundriss", "Kennwerte", "Entwurfsbericht", "Begutachtung"]);
    assert.deepEqual(checkChip({ valid: false }), { text: "nicht gültig", tone: "warn" });
    assert.deepEqual([verdictWord("met"), verdictWord("not met"), verdictWord("left to judge")], ["erfüllt", "nicht erfüllt", "dem Agenten überlassen"]);
    assert.deepEqual(lineRows([{ file: "criteria", id: "x", change: "text", before: "a", after: "b" }] as never).map((r) => [r.change, r.kind]), [["umformuliert", "text"]]);
    assert.equal(fromWords({ name: "i0", role: "edit" }), "Sie sind von i0 ausgegangen");
    const f = inputsModel(sheet).fields.map((x) => x.k);
    assert.equal(f.length, enFields.length);
    assert.ok(f.includes("Anweisungen wie gesendet") && !f.includes("Instructions as sent"));
    assert.ok(reportRows(sheet).map((r) => r.k).includes("Zusammenfassung"));
    assert.equal(checkedNote(said), "Von den Werkzeugen geprüft; die für diesen Auftrag verlangte Begutachtung ist nicht gelaufen.");
  });
});

test("the walls a job proposes", () => {
  const plans = (...c: (string | null)[]) => c.map((check) => ({ check }));
  assert.equal(checkWords([]), "no designs");
  assert.equal(checkWords(plans(null)), "1 design, not checked yet");
  assert.equal(checkWords(plans("valid, target met", "valid, target not met")), "2 designs, both valid, 1 meets the target");
  assert.equal(checkWords(plans("valid, target met", "not valid", null)), "3 designs, 1 valid, 1 meets the target, 1 not checked yet");
  assert.equal(checkWords(plans("valid, target met", "valid, target met")), "2 designs, both valid, both meet the target");
  assert.deepEqual([m2(95.66), m2(null), signed(15.54), signed(-15.8), signed(0.01)], ["95.7", "–", "+15.5", "−15.8", "±0.0"]);
  assert.equal(mixWords({ range: { min: 60, max: 80, inside: true } }), " (mix 60 to 80 m²)");
  assert.equal(OUTSIDE_MIX, "outside the mix range");
  const opt = (option: string, moves: unknown[], n: number) => ({ option, moves, apartments: [], plans: Array.from({ length: n }, () => ({ check: null })) });
  const card = { job: "J9", from: "S2", title: "Larger living room", apartments: ["F2-03", "F2-04"], options: [opt("A", [{}], 1), opt("B", [], 2)], choice: { state: "open" } } as never;
  assert.equal(cardHead(card), "J9 proposes new walls · F2-03, F2-04 · 2 options");
  assert.equal(cardHead({ ...(card as object), title: "J9 proposes new walls, as the server says" } as never), "J9 proposes new walls, as the server says");
  assert.deepEqual(cardActions(card).accept.map((a) => [a.label, a.title]), [["Accept A", "Makes a new subdivision from S2 with these walls and takes A's 1 design"], ["Accept B", "Takes B's 2 designs"]]);
  assert.equal(cardActions({ ...(card as object), choice: { state: "accepted", option: "A", subdivision: "S3" } } as never).status, "Accepted A: S3 (from S2)");
  assert.equal(cardActions({ ...(card as object), choice: { state: "accepted", option: "B", subdivision: "S2" } } as never).status, "Accepted B: its designs are taken");
  assert.equal(cardActions({ ...(card as object), choice: { state: "set_aside" } } as never).status, "Set aside: you can still accept an option here");
  assert.deepEqual(switchItems(card).map((s) => s.label), ["A", "B", "Today"]);
  assert.deepEqual([viewTitle(card, "today"), viewTitle(card, "A"), viewTitle(card, "B")], ["J9 · new walls · today's walls and designs", "J9 · new walls · option A of 2", "J9 · new walls · option B of 2 (today's walls)"]);
  assert.equal(cameNote(card, "S4"), "shown on S2, where J9 worked; you came from S4");
  assert.equal(designWords({ proposal: "J9/F2-03/B", check: "valid, target met", furniture_score: 93.2, net_area_m2: null }), "valid, target met · furniture 93");
  german(() => {
    assert.equal(checkWords([]), "keine Entwürfe");
    assert.equal(checkWords(plans("valid, target met")), "1 Entwurf, gültig, Ziel erreicht");
    assert.equal(checkWords(plans("valid, target met", "valid, target not met")), "2 Entwürfe, beide gültig, 1 erreicht das Ziel");
    assert.equal(checkWords(plans("not valid", "not valid", null)), "3 Entwürfe, keiner gültig, 1 noch nicht geprüft");
    assert.deepEqual([m2(95.66), signed(15.54), signed(-15.8), signed(0.01), fix(1234.5)], ["95,7", "+15,5", "−15,8", "±0,0", "1234,5"]);
    assert.equal(mixWords({ range: { min: 60, max: 82.5, inside: true } }), " (Mix 60 bis 82,5 m²)");
    assert.equal(cardHead({ ...(card as object), title: "J9 proposes new walls, as the server says" } as never), "J9 schlägt neue Wände vor · F2-03, F2-04 · 2 Varianten");
    assert.deepEqual(cardActions(card).accept.map((a) => [a.label, a.title]), [["A übernehmen", "Erstellt aus S2 eine neue Aufteilung mit diesen Wänden und übernimmt den 1 Entwurf von A"], ["B übernehmen", "Übernimmt die 2 Entwürfe von B"]]);
    assert.equal(cardActions({ ...(card as object), choice: { state: "accepted", option: "A", subdivision: "S3" } } as never).status, "A übernommen: S3 (aus S2)");
    assert.deepEqual(switchItems(card).map((s) => s.label), ["A", "B", "Heute"]);
    assert.equal(viewTitle(card, "B"), "J9 · neue Wände · Variante B von 2 (aktuelle Wände)");
    assert.equal(designWords({ proposal: "J9/F2-03/B", check: "valid, target met", furniture_score: 93.2, net_area_m2: null }), "gültig, Ziel erreicht · Möblierbarkeit 93");
  });
  assert.equal(checkWords([]), "no designs");
});

test("the words the components take from the table", () => {
  const en = textsIn(JOBS, "en"), de = textsIn(JOBS, "de");
  assert.deepEqual([en.nAsking(1), en.nWorking(2), en.nWaiting(3), en.nEnded(4)], ["1 waiting for you", "2 working", "3 waiting", "4 ended"]);
  assert.deepEqual([de.nAsking(1), de.nAsking(2), de.nWorking(2), de.nEnded(4)], ["1 wartet auf Antwort", "2 warten auf Antwort", "2 in Arbeit", "4 beendet"]);
  assert.deepEqual([en.tasksName("Tasks"), en.foldTasks("Tasks"), en.openTasks("Tasks"), en.openSheetOf("A title", "design sheet")], ["Tasks", "Fold the tasks to their header", "Open the tasks", "A title: open the design sheet"]);
  assert.deepEqual([de.tasksName("Tasks"), de.openSheetOf("A title", "design sheet")], ["Aufträge", "A title: Auftragsblatt öffnen"]);
  assert.equal(en.linesApplied(1, 0, "Design Knowledge"), "1 line applied to the Design Knowledge");
  assert.equal(en.linesApplied(3, 2, "Design Knowledge"), "3 lines applied to the Design Knowledge, 2 not applied (changed since)");
  assert.equal(de.linesApplied(3, 2, "Design Knowledge"), "3 Zeilen in die Entwurfsvorgaben übernommen, 2 nicht übernommen (inzwischen geändert)");
  assert.equal(en.usedToggle(false, "Design Knowledge", 2), "show the Design Knowledge as used · 2 lines differ from today's");
  assert.equal(en.usedToggle(true, "Design Knowledge", 0), "hide the Design Knowledge as used");
  assert.equal(de.usedToggle(false, "Design Knowledge", 1), "Entwurfsvorgaben wie verwendet anzeigen · 1 Zeile weicht von den heutigen ab");
  assert.equal(en.reportShow(["Asked", "What worked", "Summary"]), "show the agent's report (asked, what worked, summary)");
  assert.equal(de.reportShow(["Aufgabe", "Zusammenfassung"]), "Bericht des Agenten anzeigen (Aufgabe, Zusammenfassung)");
  assert.equal(en.attemptCaption("F2-03", "B", "A 2", "the kitchen to the north"), "F2-03 on the walls of option B, attempt A 2: the kitchen to the north");
  assert.equal(de.attemptCaption("F2-03", null, 2, null), "F2-03, Versuch 2");
  assert.deepEqual([en.m2(72.46), de.m2(72.46), en.furniture(92.6), de.furniture(92.6)], ["72.5 m²", "72,5 m²", "furniture 93", "Möblierbarkeit 93"]);
  assert.deepEqual([en.acceptAll(3), en.acceptAllLines(1), en.acceptAllLines(4), en.findings(1, false), en.findings(2, true)], ["Accept all 3", "Accept all 1 line", "Accept all 4 lines", "1 finding of the archive check", "2 findings of the archive check; the studio can fix some on your click"]);
  assert.deepEqual([de.acceptAll(3), de.acceptAllLines(4), de.findings(2, true)], ["Alle 3 übernehmen", "Alle 4 Zeilen übernehmen", "2 Befunde der Archivprüfung; einige kann das Studio auf Ihren Klick beheben"]);
  assert.deepEqual([en.optionsFor(1, ["F2-03", "F2-04"]), en.designAfter(null), en.todayBefore("x")], ["One option for the walls between F2-03, F2-04; each is accepted as a whole, its walls with its designs.", "no design", "; today x"]);
  assert.equal(de.optionsFor(2, ["F2-03", "F2-04"]), "2 Varianten für die Wände zwischen F2-03, F2-04; jede wird als Ganzes übernommen, ihre Wände mit ihren Entwürfen.");
  assert.deepEqual([en.docLabel(true, "N1"), en.docLabel(false, "U2"), de.docLabel(true, "N1"), en.fileWhere("Criteria"), de.fileWhere("Kriterien")], ["Research N1", "File U2", "Recherche N1", "criteria", "Kriterien"]);
});
