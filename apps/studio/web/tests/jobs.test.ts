// Job cards and the jobs panel: the agents' names, the choice preset to the suggestion, Codex only where allowed and
// with its second question, and the panel rows (time, cost or tokens, activity, queue place, stop); a job agent's
// question to the architect (AP19): the row "waiting for you", the question card in the chat's timeline, the answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentChoices, agentLabel, agentLine, answerRequest, answerText, canStop, choiceChanged, confirmRequest, effortOptions, jobRow, offerNote, offerWaits, openQuestion, panelJobs, presetChoice, presetEffort, secondQuestion, takesWindows, WINDOWS_CHOICES, windowsNote, windowsOf, withEffort, workingByApartment } from "../src/studio/jobs";
import { timeline } from "../src/studio/chat";
import type { AgentInfo, JobQuestion, JobView, Turn } from "../src/studio/contract";

const agents: AgentInfo[] = [
  { name: "claude-code", label: "Claude Code", models: ["opus", "fable", "sonnet", "haiku"], default_model: "opus", needs_confirmation: false },
  { name: "codex", label: "Codex", models: ["gpt-6-astra"], default_model: "gpt-6-astra", needs_confirmation: true, kinds: ["design", "archive"] },
];

const job = (over: Partial<JobView> = {}): JobView => ({
  id: "J8",
  kind: "design",
  title: "Bedrooms to the courtyard in F2-03 and F2-04",
  apartments: [{ id: "F2-03", start: "new" }, { id: "F2-04", start: "accepted" }],
  summary: "The architect wants both bedrooms on the courtyard side.",
  suggested: { agent: "claude-code", model: "fable", why: "two linked layouts on a hard outline" },
  agent: null,
  state: "proposed",
  ...over,
});

test("the agents carry the page's names", () => {
  assert.deepEqual(agentChoices(agents, "design").map((c) => c.label), ["Claude Opus", "Claude Fable", "Claude Sonnet", "Claude Haiku", "Codex Astra"]);
  assert.equal(agentLabel("claude-code", "haiku"), "Claude Haiku");
  assert.equal(agentLabel("codex", null), "Codex Astra");
});

test("Codex is offered only for design and archive jobs", () => {
  assert.ok(agentChoices(agents, "archive").some((c) => c.agent === "codex"));
  for (const k of ["brief", "analytics", "research"]) assert.ok(!agentChoices(agents, k).some((c) => c.agent === "codex"), k);
});

test("the choice is preset to the suggestion, and changeable", () => {
  const ch = agentChoices(agents, "design");
  assert.equal(presetChoice(job(), ch)?.label, "Claude Fable");
  assert.equal(presetChoice(job({ suggested: { agent: "codex", model: "gpt-6-astra", why: "drawing" } }), ch)?.label, "Codex Astra");
  assert.equal(presetChoice(job({ suggested: { agent: "claude-code", model: "unknown" } }), ch)?.label, "Claude Opus");
  const r = confirmRequest(job(), ch[3], false);
  assert.deepEqual(r, { ask: false, body: { job: "J8", agent: "claude-code", model: "haiku", confirm: false, effort: null } });
});

test("Codex asks a second time, naming the shared credits, and sends the confirmation only then", () => {
  const codex = agentChoices(agents, "design").find((c) => c.agent === "codex")!;
  const first = confirmRequest(job(), codex, false);
  assert.equal(first.ask, true);
  assert.equal(first.body.confirm, false);
  assert.match(secondQuestion(codex, job()), /Codex Astra uses credits that are limited and shared/);
  assert.deepEqual(confirmRequest(job(), codex, true), { ask: false, body: { job: "J8", agent: "codex", model: "gpt-6-astra", confirm: true, effort: null } });
});

test("panel rows: time, tokens while a step works, cost when ended, activity, queue place", () => {
  const now = Date.parse("2026-10-17T12:10:30Z");
  const working = jobRow(job({ state: "working", agent: { name: "claude-code", model: "opus" }, started: "2026-10-17T12:00:00Z", tokens: 48200, activity: "checking a drawing of F2-03" }), now);
  assert.equal(working.time, "10 min 30 s");
  assert.equal(working.money, "48k tokens");
  assert.equal(working.activity, "checking a drawing of F2-03");
  assert.equal(working.agent, "Claude Opus");
  assert.equal(working.canStop, true);
  const reviewing = jobRow(job({ state: "reviewing", agent: { name: "claude-code", model: "opus" }, seconds: 75, cost_usd: 1.234, tokens: 900 }), now);
  assert.equal(reviewing.money, "API ≈ $1.23 + 900 tokens");
  assert.equal(reviewing.time, "1 min 15 s");
  const done = jobRow(job({ state: "done", agent: { name: "claude-code", model: "opus" }, started: "2026-10-17T11:00:00Z", finished: "2026-10-17T11:42:05Z", cost_usd: 3.5, tokens: 12 }), now);
  assert.deepEqual([done.time, done.money, done.activity, done.canStop], ["42 min 05 s", "API ≈ $3.50", null, false]);
  const waiting = jobRow(job({ state: "waiting", position: 2 }), now);
  assert.deepEqual([waiting.queue, waiting.time, waiting.money, waiting.canStop], ["2nd in the queue", "", "", true]);
  assert.equal(jobRow(job({ state: "waiting", position: 1 }), now).queue, "next in the queue");
  const failed = jobRow(job({ state: "failed", error: "the agent reached its time limit", seconds: 3600 }), now);
  assert.equal(failed.activity, "the agent reached its time limit");
  assert.equal(jobRow(job({ apartments: ["a", "b", "c", "d", "e"].map((id) => ({ id, start: "new" })) }), now).apartments, "a, b +3");
});

test("the panel lists confirmed jobs: working first, waiting by place, then ended, newest first", () => {
  const list = panelJobs([
    job({ id: "J1", state: "done" }),
    job({ id: "J2", state: "proposed" }),
    job({ id: "J3", state: "waiting", position: 2 }),
    job({ id: "J4", state: "working" }),
    job({ id: "J5", state: "waiting", position: 1 }),
    job({ id: "J6", state: "dismissed" }),
    job({ id: "J7", state: "failed" }),
  ]);
  assert.deepEqual(list.map((j) => j.id), ["J4", "J5", "J3", "J7", "J1"]);
});

test("the canvas marks the apartments a waiting or working job of the subdivision is on", () => {
  const m = workingByApartment(
    [
      job({ id: "J1", state: "working", subdivision: "S1" }),
      job({ id: "J2", state: "waiting", subdivision: "S1", apartments: [{ id: "F2-03", start: "new" }] }),
      job({ id: "J3", state: "done", subdivision: "S1" }),
      job({ id: "J4", state: "working", subdivision: "S2" }),
      job({ id: "J5", state: "proposed", subdivision: "S1" }),
    ],
    "S1",
  );
  assert.deepEqual(m, { "F2-03": ["J1", "J2"], "F2-04": ["J1"] });
});

// ------------------------------------------------------------------------------------- a job asks the architect (AP19) --

const question = (over: Partial<JobQuestion> = {}): JobQuestion => ({
  n: 1,
  asked: "2026-10-18T12:05:00",
  question: "Which candidate should I adapt for F2-03?",
  options: [
    { key: "A", title: "Candidate with a hall", text: "Closest outline.", picture: "questions/Q1/A.png" },
    { key: "B", title: "Candidate with an open kitchen", text: "Brighter.", picture: null },
  ],
  then: "A or B: I adapt that one.",
  answer: null,
  ...over,
});

test("a job waiting for the architect's answer: its row says so, shows the question and the time it waited apart, and can be stopped", () => {
  const q = question();
  const r = jobRow(job({ state: "asking", agent: { name: "claude-code", model: "opus" }, started: "2026-10-18T12:00:00", seconds: 300, asking_s: 125, cost_usd: 0.4, question: q, questions: [q] }), Date.parse("2026-10-18T12:10:00"));
  assert.equal(r.stateLabel, "waiting for you");
  assert.equal(r.activity, "asks: Which candidate should I adapt for F2-03?");
  assert.equal(r.time, "5 min 00 s");
  assert.equal(r.waited, "waited 2 min 05 s");
  assert.equal(r.money, "API ≈ $0.40");          // the cost of the runs before the question
  assert.equal(r.canStop, true);
  assert.equal(r.queue, null);
  assert.ok(canStop("asking") && canStop("waiting") && !canStop("done") && !canStop("proposed"));
  // answered: back in the queue, with its working time kept
  const w = jobRow(job({ state: "waiting", position: 1, started: "2026-10-18T12:00:00", seconds: 300, asking_s: 125 }), Date.parse("2026-10-18T12:10:00"));
  assert.equal(w.queue, "next in the queue");
  assert.equal(w.time, "5 min 00 s");
  assert.equal(w.activity, null);
  assert.equal(jobRow(job({ state: "done", seconds: 60 }), 0).waited, null);
});

test("the panel lists the jobs waiting for the architect first", () => {
  const list = panelJobs([job({ id: "J1", state: "working" }), job({ id: "J2", state: "asking" }), job({ id: "J3", state: "waiting", position: 1 })]);
  assert.deepEqual(list.map((j) => j.id), ["J2", "J1", "J3"]);
});

test("the answer: a choice, words, or both; never nothing, never a key the question lacks", () => {
  const q = question();
  assert.deepEqual(answerRequest(q, "B", "  keep the kitchen open "), { body: { key: "B", text: "keep the kitchen open" } });
  assert.deepEqual(answerRequest(q, "A", ""), { body: { key: "A", text: null } });
  assert.deepEqual(answerRequest(q, null, "neither, search again"), { body: { key: null, text: "neither, search again" } });
  assert.deepEqual(answerRequest(q, null, " "), { error: "Choose an option or write your answer." });
  assert.deepEqual(answerRequest(q, "C", ""), { error: "There is no option C." });
  assert.deepEqual(answerRequest(question({ options: [] }), null, ""), { error: "Write your answer." });
  assert.equal(answerText(q), null);
  const onCard = question({ answer: { key: "B", title: "Candidate with an open kitchen", text: "keep it open", at: "2026-10-18T12:07:00", via: "card" } });
  assert.equal(answerText(onCard), 'You answered B (Candidate with an open kitchen): "keep it open" on the card.');
  const inChat = question({ answer: { key: null, text: "the hall one", at: "2026-10-18T12:07:00", via: "chat", turn: 4, architect: "J8: the hall one" } });
  assert.equal(answerText(inChat), 'You answered "the hall one" in the chat (turn 4).');
  // the open question of a job: only while it waits for the architect
  assert.equal(openQuestion(job({ state: "asking", questions: [onCard, question({ n: 2 })] }))?.n, 2);
  assert.equal(openQuestion(job({ state: "waiting", questions: [onCard] })), null);
});

test("the chat shows a job's question as a card of the job at the time it asked", () => {
  const turns = [
    { n: 1, at: "2026-10-18T12:00:00", user: "Find candidates for F2-03.", state: "done" },
    { n: 2, at: "2026-10-18T12:10:00", user: "J8: take B.", state: "done", answers: ["J8"] },
  ] as Turn[];
  const q1 = question({ answer: { key: "B", text: null, at: "2026-10-18T12:10:05", via: "chat", turn: 2 } });
  const q2 = question({ n: 2, asked: "2026-10-18T12:20:00", question: "Anything else?", options: [] });
  const jobs = [job({ id: "J8", state: "asking", questions: [q1, q2], question: q2 })];
  const items = timeline({ turns, cards: [] }, jobs);
  assert.deepEqual(items.map((x) => (x.kind === "turn" ? x.turn.n : x.kind === "question" ? `${x.job.id}/Q${x.question.n}` : x.card.id)), [1, "J8/Q1", 2, "J8/Q2"]);
});

// The effort of a job's agent (AP25): proposed with the agent, shown beside the model on the card, the architect's to change.
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const KIND = { design: "high", archive: "medium", brief: "medium", analytics: "low", research: "medium", archive_check: "low" };
const effortAgents: AgentInfo[] = [
  { name: "claude-code", models: ["opus", "sonnet"], default_model: "opus", efforts: LEVELS, default_effort: "medium", effort_by_kind: KIND },
  { name: "codex", models: [], default_model: "gpt-6-astra", needs_confirmation: true, kinds: ["design", "archive"], efforts: LEVELS, default_effort: "high", effort_by_kind: KIND },
  { name: "placer", models: ["none"], default_model: "none", kinds: ["archive"], efforts: [], default_effort: null, effort_by_kind: { archive: null } },
];

test("effort: the card starts at the proposed level, else the agent's default for the kind; none for the direct placement", () => {
  const ch = agentChoices(effortAgents, "archive");
  const opus = ch.find((c) => c.key === "claude-code|opus")!;
  const codex = ch.find((c) => c.agent === "codex")!;
  const placer = ch.find((c) => c.agent === "placer")!;
  assert.deepEqual([opus.efforts, opus.defaultEffort, codex.defaultEffort, placer.efforts, placer.defaultEffort], [LEVELS, "medium", "medium", [], null]);
  const proposed = job({ kind: "archive", suggested: { agent: "claude-code", model: "opus", effort: "xhigh", why: "hard outline, effort xhigh" } });
  assert.equal(presetEffort(proposed, opus), "xhigh");
  assert.equal(presetEffort(job({ kind: "archive", suggested: { agent: "claude-code", model: "opus" } }), opus), "medium");
  assert.equal(presetEffort(proposed, placer), null);
  assert.equal(agentChoices(effortAgents, "design")[0].defaultEffort, "high");
  assert.equal(agentChoices(effortAgents, "analytics")[0].defaultEffort, "low");
  // the options beside the model, the proposed level marked; none for the placer
  assert.deepEqual(effortOptions(proposed, opus).map((o) => o.label), ["effort low", "effort medium", "effort high", "effort xhigh (proposed)", "effort max"]);
  assert.deepEqual(effortOptions(proposed, placer), []);
});

test("effort: the architect's level goes with the confirm; another agent starts again from the proposed level or its default", () => {
  const ch = agentChoices(effortAgents, "archive");
  const opus = ch.find((c) => c.key === "claude-code|opus")!;
  const codex = ch.find((c) => c.agent === "codex")!;
  const placer = ch.find((c) => c.agent === "placer")!;
  const proposed = job({ kind: "archive", suggested: { agent: "claude-code", model: "opus", effort: "xhigh" } });
  // as proposed: the proposed level, nothing changed
  const asIs = withEffort(proposed, opus)!;
  assert.equal(asIs.effort, "xhigh");
  assert.equal(choiceChanged(proposed, asIs), false);
  assert.equal(confirmRequest(proposed, asIs, false).body.effort, "xhigh");
  // The architect's override on the card
  const low = withEffort(proposed, opus, "low")!;
  assert.equal(choiceChanged(proposed, low), true);
  assert.deepEqual(confirmRequest(proposed, low, false), { ask: false, body: { job: "J8", agent: "claude-code", model: "opus", confirm: false, effort: "low" } });
  // a level the agent does not take is never sent: the preset instead
  assert.equal(withEffort(proposed, opus, "ultra")!.effort, "xhigh");
  // another agent: the proposed level when it takes it (Codex, with its second question), none for the placer
  const cx = withEffort(proposed, codex)!;
  assert.equal(cx.effort, "xhigh");
  assert.deepEqual(confirmRequest(proposed, cx, true).body, { job: "J8", agent: "codex", model: "gpt-6-astra", confirm: true, effort: "xhigh" });
  assert.equal(withEffort(proposed, placer)!.effort, null);
  assert.equal(confirmRequest(proposed, withEffort(proposed, placer)!, false).body.effort, null);
  // a proposal without a level for the placer: Claude then starts at its default for the kind
  const forPlacer = job({ kind: "archive", suggested: { agent: "placer", model: "none" } });
  assert.equal(withEffort(forPlacer, opus)!.effort, "medium");
});

test("effort: the agent line names it", () => {
  assert.equal(agentLine("claude-code", "opus", "high"), "Claude Opus, effort high");
  assert.equal(agentLine("codex", null, "max"), "Codex Astra, effort max");
  assert.equal(agentLine("placer", "none", null), "Direct placement (no AI)");
  assert.equal(agentLine("claude-code", "sonnet", undefined), "Claude Sonnet");
});

test("the windows line of a job's card (AP61, WINDOWS.md 3, W3): three choices, ignored by default, whose choice it is", () => {
  assert.deepEqual(WINDOWS_CHOICES.map((c) => [c.value, c.label]), [
    ["ignore", "Windows: ignored, as now"],
    ["respect", "Windows: respect yours"],
    ["place", "Windows: respect and suggest"],
  ]);
  assert.ok(WINDOWS_CHOICES.every((c) => c.title.length > 20));
  assert.equal(takesWindows(job()), true);
  assert.equal(takesWindows(job({ kind: "archive" })), true);
  for (const kind of ["brief", "analytics", "research", "archive_check", "studio"]) assert.equal(takesWindows(job({ kind })), false, kind);
  // the default, and an answer of an older server without the field
  assert.equal(windowsOf(job()), "ignore");
  assert.equal(windowsOf(job({ windows: "ignore" })), "ignore");
  assert.equal(windowsOf(job({ windows: "respect" })), "respect");
  assert.equal(windowsOf(job({ windows: "place" })), "place");
  assert.equal(windowsOf(job({ windows: "bogus" as never })), "ignore");
  assert.equal(windowsNote(job()), null);
  assert.equal(windowsNote(job({ windows: "respect", windows_because: "respect my windows" })), 'you said: "respect my windows"');
  assert.equal(windowsNote(job({ windows_dropped: true })), "the studio agent asked for windows without your words: ignored");
  assert.equal(windowsNote(job({ windows: "ignore", windows_by: "architect" })), "your choice");
  // a job of before 2026-12-20 names the architect by another word (studio/architect.ts): read as the same
  assert.equal(windowsNote(job({ windows: "ignore", windows_by: String.fromCharCode(109, 97, 114, 116, 105, 110) })), "your choice");
  assert.equal(agentLabel(String.fromCharCode(109, 97, 114, 116, 105, 110), null), "By hand");
  assert.equal(agentLabel("architect", null), "By hand");
  assert.equal(windowsNote(job({ windows: "place", windows_because: "x", windows_by: "architect" })), "your choice");
});

test("R9 (H270): a design proposal waits for the archive's offer; no Confirm meanwhile", () => {
  const base = { state: "proposed" as const };
  assert.equal(offerWaits({ ...base, offer: { state: "asking" } }), true);
  assert.equal(offerWaits({ ...base, offer: { state: "offered", words: "x" } }), true);
  assert.equal(offerWaits({ ...base, offer: { state: "none", words: "Nothing stored fits F1-02" } }), false);
  assert.equal(offerWaits({ ...base, offer: null }), false);
  assert.equal(offerWaits({ state: "waiting", offer: { state: "offered" } }), false);
  assert.equal(offerNote({ ...base, offer: { state: "asking" } }), "Looking in the archive first.");
  assert.equal(offerNote({ ...base, offer: { state: "skipped", words: "Your words ask for a new design" } }), "Your words ask for a new design");
  assert.equal(offerNote({ state: "done", offer: { state: "answered", words: "x" } }), null);
});

test("H370: the chat's cards follow the jobs and their states, not every copy of the list", async () => {
  const { jobsStamp } = await import("../src/studio/jobs");
  const a = [{ id: "J1", state: "working" as JobView["state"] }, { id: "J2", state: "done" as JobView["state"] }];
  assert.equal(jobsStamp(a), jobsStamp(a.map((x) => ({ ...x }))), "a new copy of the same list reads no card again");
  assert.notEqual(jobsStamp(a), jobsStamp([a[0], { ...a[1], state: "failed" as JobView["state"] }]), "a job's new state reads them again");
  assert.notEqual(jobsStamp(a), jobsStamp([...a, { id: "J3", state: "proposed" as JobView["state"] }]), "a new job reads them again");
  assert.equal(jobsStamp([]), "");
});
