// The server's answers as WP1 and WP2 give them (shapes read from apps/studio/server/src/stc_studio/chat.py, designs.py,
// sheet.py and jobs.py) read into the page's shapes: turn cards as job and card ids, every option card with its choice
// and picture URLs, the accepted design as an id, the proposals still waiting, and the sheet's pictures, comments,
// brief as used and details.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normChat, normDesigns, normSheet, waitingProposals } from "../src/studio/normalize";
import { briefAsUsed, inputsModel, lineRows } from "../src/studio/sheet";
import { agentChoices } from "../src/studio/jobs";
import { timeline, turnCards, turnJobs } from "../src/studio/chat";
import type { JobView } from "../src/studio/contract";

const F = "C:/p/Haus A";
const pic = (job: string, path: string) => `/api/studio/job_picture?folder=${encodeURIComponent(F)}&job=${job}&path=${encodeURIComponent(path)}`;

const chatRaw = {
  running: false,
  live: null,
  session: "s-1",
  session_started: true,
  agent: { name: "claude-code", label: "Claude", model: "opus" },
  turns: [
    {
      n: 1, at: "2026-10-18T10:00:00", user: "Design F2-03", auto: null, context: null, model: "opus", state: "done", reply: "I propose J1.",
      changes: [], restored: [], ids_given: [], refused: [], cost_usd: 0.2, duration_s: 30, error: null, finished: "2026-10-18T10:00:30", resumed: false,
      cards: [{ type: "job", id: "J1", job: { id: "J1", state: "proposed" } }, { type: "options", id: "O1", card: { id: "O1" } }],
    },
    { n: 2, at: "2026-10-18T10:20:00", user: "The architect chose A", auto: { card: "J1", key: "A" }, state: "done", reply: "Fine.", cards: [] },
    { n: 3, at: "2026-10-18T10:30:00", state: "new-conversation" },
  ],
  options: [
    {
      id: "O1", question: "Which way?", about: null, chosen: null,
      options: [
        { key: "A", title: "Courtyard", text: null, picture: "view/similar/F2-03-1/cand-1.png", picture_url: "/api/studio/card_picture?folder=x&card=O1&key=A" },
        { key: "B", title: "Street", picture: null, picture_url: null },
      ],
    },
    {
      card: "J1", job: "J1", id: "J1", question: "Which candidate?", about: { apartments: ["F2-03"] }, at: "2026-10-18T10:10:00",
      options: [{ key: "A", title: "B17", text: "mirrored", picture: { job: "J1", path: "options/A.png" } }],
      chosen: { key: "A", at: "2026-10-18T10:19:00" },
    },
  ],
};

test("chat_state: turn cards become job ids and card ids; every option card with its choice and pictures", () => {
  const c = normChat(chatRaw, F);
  assert.deepEqual(c.turns.map((t) => [t.n, t.jobs, t.cards, t.auto]), [[1, ["J1"], ["O1"], false], [2, [], [], true], [3, [], [], false]]);
  assert.deepEqual(c.cards?.map((k) => [k.id, k.chosen, k.job]), [["O1", null, null], ["J1", "A", "J1"]]);
  assert.equal(c.cards?.[0].options[0].picture, "/api/studio/card_picture?folder=x&card=O1&key=A");
  assert.equal(c.cards?.[0].options[1].picture, null);
  assert.equal(c.cards?.[1].options[0].picture, pic("J1", "options/A.png"));
  const jobs = [{ id: "J1", state: "done", title: "t", kind: "archive", apartments: [], summary: "", suggested: { agent: "claude-code", model: "opus" }, agent: null, finished: "2026-10-18T10:10:00" }] as JobView[];
  assert.deepEqual(turnJobs(c.turns[0], jobs).map((j) => j.id), ["J1"]);
  assert.deepEqual(turnCards(c.turns[0], c.cards).map((k) => k.id), ["O1"]);
  // the job's card shows after the turn that proposed it and before the turn of the choice
  assert.deepEqual(timeline(c, jobs).map((x) => (x.kind === "turn" ? x.turn.n : x.kind === "job-card" ? x.card.id : `${x.job.id}/Q${x.question.n}`)), [1, "J1", 2, 3]);
});

test("designs: the accepted design as its id; waiting proposals are the newer ones not accepted", () => {
  const raw = {
    subdivision: "S1",
    apartments: {
      "F2-03": {
        accepted: { proposal: "J2/F2-03/A", at: "t", outline_key: "k", concept: "c" }, drawing: null, fits: true, history: [], working: [],
        proposals: [
          { id: "J1/F2-03/A", job: "J1", drawing: null, accepted: false },
          { id: "J2/F2-03/A", job: "J2", drawing: null, accepted: true },
          { id: "J3/F2-03/B", job: "J3", drawing: null, accepted: false },
        ],
      },
      "F2-04": { accepted: null, drawing: null, fits: null, history: [], proposals: [{ id: "J1/F2-04/A", job: "J1", drawing: null, accepted: false }], working: ["J4"] },
    },
  };
  const m = normDesigns(raw);
  assert.equal(m["F2-03"].accepted, "J2/F2-03/A");
  assert.deepEqual(waitingProposals(m["F2-03"]), ["J3/F2-03/B"]);
  assert.deepEqual(waitingProposals(m["F2-04"]), ["J1/F2-04/A"]);
  assert.deepEqual(m["F2-04"].working, ["J4"]);
});

test("job_sheet: picture URLs, comment places, the brief as used, accepted lines, details by the whole id, no report", () => {
  const raw = {
    head: {
      id: "J7", kind: "design", title: "t", state: "done", agent: { name: "claude-code", model: "opus", list_file: "x" }, agent_label: "Claude Opus",
      reviewer: { name: null, model: null }, seconds: 10, cost_usd: 1, cost: { agent: 1, reviewer: null },
    },
    result: {
      kind: "design", accept_all: true, options: null, report_md: null, pictures: ["charts/area.png"],
      plans: [{ proposal: "J7/F2-03/A", job: "J7", apartment: "F2-03", letter: "A", concept: "c", valid: true, furniture_score: 0.9, verdict: "accepted", lines_differ: 0, picture: { job: "J7", path: "plans/F2-03/A.png" }, drawing: null, accepted: false }],
    },
    inputs: {
      summary: "S", instructions: "I", apartments: [{ id: "F2-03", start: "new" }], agent: { name: "claude-code", model: "opus" }, suggested: { agent: "claude-code", model: "opus", why: "w" },
      comments: [{ id: "C5", text: "too narrow", status: "used", anchor: { x: 1, y: 2, floor: 1, apartment: "F2-03", room: { key: "c", name: "living room" }, design: null, outline_key: "k" } }],
      brief: [{ file: "criteria", lines: [{ id: "min-w", ticked: true, text: "Every bedroom is at least **2.75 m** wide.", differs: true, now: null }, { id: "loggia", ticked: false, text: "A loggia.", differs: false, now: {} }] }],
    },
    report: null,
    details: { "J7/F2-03/A": { proposal: "J7/F2-03/A", design: null, review: null, compare: null, measures: [], lines: {}, rooms: {} } },
  };
  const s = normSheet(raw, F);
  assert.equal(s.result.plans?.[0].picture, pic("J7", "plans/F2-03/A.png"));
  assert.deepEqual(s.result.pictures, [pic("J7", "charts/area.png")]);
  assert.equal(s.head.reviewer, null);
  assert.equal(s.result.card, null);
  assert.equal(inputsModel(s).fields.find((f) => f.k.startsWith("Comment"))?.k, "Comment C5, F2-03, living room");
  assert.deepEqual(briefAsUsed(s).map((f) => [f.file, f.differ, f.lines[0].text]), [["criteria", 1, "Every bedroom is at least 2.75 m wide."]]);
  assert.ok(s.details?.["F2-03/A"] && s.details?.["J7/F2-03/A"]);
  assert.deepEqual(s.report, {});
  const lines = lineRows([{ file: "criteria", id: "loggia", change: "ticked", before: "A loggia.", after: "A loggia.", conflict: false, accepted: true }]);
  assert.equal(lines[0].accepted, true);
});

test("the agents carry the server's names per model", () => {
  const ch = agentChoices(
    [
      { name: "claude-code", label: "Claude", models: ["opus", "fable"], model_labels: { opus: "Claude Opus", fable: "Claude Fable" }, default_model: "opus", needs_confirmation: false, kinds: ["design", "brief"] },
      { name: "codex", label: "Codex Astra", models: [], model_labels: {}, default_model: "gpt-6-astra", needs_confirmation: true, kinds: ["design", "archive"] },
    ],
    "design",
  );
  assert.deepEqual(ch.map((c) => [c.label, c.model, c.needsConfirmation]), [["Claude Opus", "opus", false], ["Claude Fable", "fable", false], ["Codex Astra", "gpt-6-astra", true]]);
});
