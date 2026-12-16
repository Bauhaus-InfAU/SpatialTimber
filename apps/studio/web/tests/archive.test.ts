// Reuse, approval and the archive on the page (AP22, AR34, AR35; src/studio/archive.ts, ARCHIVE.md 5.4), on
// answers in the shapes the server gives (designs.py, sheet.py, chat.py with archive_add.py and approvals.py): the
// Approve button only on designs with measures, its seal and the withdrawal; the source chip and "mirrored" in the
// designs list; the sheet's source line and conditions table, and the conditions among the inputs; the archive card's
// rows with each near duplicate's tick unticked by default and Add sending only the ticked ones; the approval card's
// button calling design_approve with the card; the direct placement's label.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api } from "../src/api";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addBody, addSummary, approveAction, archiveTag, cameFrom, canAdd, cardStateText, checkBody, checkCounts, checkHeading, checkSentence, checkWords, conditionRows, conditionsText, footLine, inArchiveText, nearRows, rowWords, sealText, sourceBadge, sourceChip, variantOf } from "../src/studio/archive";
import type { ArchiveCard, ArchiveRow, ArchiveStatus } from "../src/studio/archive";
import { ArchiveCheck } from "../src/ui/ArchiveAdd";
import type { ArchiveAsk } from "../src/ui/ArchiveAdd";
import { readFileSync } from "node:fs";
import { designRows } from "../src/studio/apartment";
import type { AgentInfo } from "../src/studio/contract";
import { agentChoices, agentLabel, KIND_LABEL, PLACER_LABEL } from "../src/studio/jobs";
import { normChat, normDesigns, normSheet } from "../src/studio/normalize";
import { inputsModel } from "../src/studio/sheet";

const MARTIN = { by: "the architect", at: "2026-10-18T10:02:11", via: "button" };
const row = (id: string, o: Record<string, unknown> = {}) => {
  const [job, , letter] = id.split("/");
  return { id, job, letter, variant: `${job}-${letter}`, title: `Title of ${job}`, kind: "archive", agent: { name: "placer", model: "none" },
    finished: "2026-10-18T10:00:00", concept: null, verdict: null, valid: true, furniture_score: 70, picture: null, accepted: false,
    accepted_before: [], fits: true, why: null, measured: true, approved: null, source: null, ...o };
};

test("the Approve button only on designs with measures; the seal; the same button withdraws", () => {
  assert.equal(approveAction({ measured: false, approved: null }), null);
  assert.equal(approveAction({ approved: null }), null);
  assert.deepEqual(approveAction({ measured: true, approved: null }), { label: "Approve", approved: true });
  assert.deepEqual(approveAction({ measured: true, approved: MARTIN }), { label: "Withdraw approval", approved: false });
  assert.equal(sealText(null), null);
  assert.match(sealText(MARTIN)!, /^Approved, 18 Oct/);
  assert.match(sealText({ ...MARTIN, where: "archive" })!, /in the archive/);
});

test("the designs list: seal, approve or withdraw, the source chip and mirrored", () => {
  const ans = {
    subdivision: "S2",
    apartments: {
      "F1-02": {
        accepted: { proposal: "J3/F1-02/A", at: "2026-10-18T11:00:00", outline_key: "k", approved: MARTIN, source: { kind: "archive" } },
        drawing: null, fits: true, outline_key: "k", history: [], proposals: [], working: [],
        designs: [
          row("J5/F1-02/A", { source: { kind: "project", design: "J1/F1-06/A", variant: "J1-A", subdivision: "S1", sym: "mx", mirrored: true, changed: false } }),
          row("J4/F1-02/A", { source: { kind: "archive", drawing: "dz1-abc", sym: "id", mirrored: false, changed: true, provenance: { model: "gpt-6-astra", brief: "T2-core", record: "R057" } } }),
          row("J3/F1-02/A", { accepted: true, approved: MARTIN, source: null }),
          row("J2/F1-02/A", { measured: false }),
        ],
      },
    },
  };
  const m = normDesigns(ans);
  assert.equal(m["F1-02"].accepted, "J3/F1-02/A");
  assert.deepEqual(m["F1-02"].accepted_approved, MARTIN);
  const rows = designRows(m["F1-02"], null, "F1-02");
  assert.equal(rows[0].source!.text, "from J1-A (S1), mirrored");
  assert.match(rows[0].source!.title, /From this project: J1\/F1-06\/A, unchanged/);
  assert.equal(rows[1].source!.text, "from the archive, adapted");
  assert.match(rows[1].source!.title, /gpt-6-astra, T2-core, R057/);
  assert.equal(rows[2].source, null);
  assert.deepEqual(rows.map((r) => !!r.seal), [false, false, true, false]);
  assert.deepEqual(rows.map((r) => r.approve?.label ?? null), ["Approve", "Approve", "Withdraw approval", null]);
  assert.equal(sourceBadge(ans.apartments["F1-02"].designs[0].source as never), "J1-A · S1");
  assert.equal(sourceBadge({ kind: "archive" }), "archive");
  assert.equal(sourceBadge({ kind: "new" }), null);
  assert.equal(sourceChip({ kind: "new" }), null);
});

test("the sheet: source line, conditions table, conditions among the inputs", () => {
  const sh = normSheet(
    {
      head: { id: "J5", kind: "archive", title: "From the project", state: "done", agent: { name: "claude-code", model: "opus" } },
      result: {
        kind: "archive",
        plans: [
          {
            proposal: "J5/F1-02/A", apartment: "F1-02", job: "J5", measured: true, approved: null, picture: "plans/F1-02/A.png",
            source: { kind: "project", design: "J1/F1-06/A", variant: "J1-A", subdivision: "S1", changed: false },
            source_line: "From this project: J1 F1-06 A in S1, unchanged.",
            conditions: [
              { name: "measure apartment-furniture-score", state: "met", value: 92, why: null, judged: null },
              { name: "judge", state: "judge", value: "bright", why: "the tools cannot evaluate this", judged: { state: "met", how: "the living room has two windows" } },
              { name: "approved", state: "not met", value: false, why: null, judged: null },
            ],
          },
        ],
      },
      inputs: { summary: "Take it over.", conditions: { sources: ["project"], fit: "shape", approved: true, measures: [{ id: "apartment-furniture-score", min: 90 }], judge: ["bright"] }, ask_first: true },
      report: null,
      details: {},
    },
    "C:/p",
  );
  const p = sh.result.plans![0];
  assert.equal(p.source_line, "From this project: J1 F1-06 A in S1, unchanged.");
  assert.match(p.picture!, /job_picture\?folder=/);
  const t = conditionRows(p.conditions);
  assert.deepEqual(t.map((r) => [r.name, r.state, r.tone]), [
    ["measure apartment-furniture-score", "met", "ok"],
    ["judge", "judged by the agent: met", "ok"],
    ["approved", "not met", "no"],
  ]);
  assert.match(t[1].detail, /two windows/);
  assert.deepEqual(conditionRows([{ name: "judge", state: "judge", why: "only the agent" }]).map((r) => r.state), ["left to the agent"]);
  const f = inputsModel(sh).fields.find((x) => x.k === "Conditions")!;
  assert.match(f.v, /from this project; exactly the same outline; approved only; apartment-furniture-score at least 90; "bright" \(judged by the agent\); asks you before adapting/);
  assert.equal(conditionsText({}), null);
});

const CARD = {
  id: "R1", type: "archive", kind: "add", turn: 3, state: "open", note: "add floor 1", job: null, confirmed: null, results: [], problems: [],
  rows: [
    { design: "J1/F1-02/A", apartment: "F1-02", job: "J1", letter: "A", variant: "J1-A", status: "new", picture_url: "/api/studio/card_picture?card=R1&key=J1-F1-02-A", approved: MARTIN, near: null },
    { design: "J1/F1-04/A", apartment: "F1-04", job: "J1", letter: "A", variant: "J1-A", status: "exact", near: null },
    { design: "J1/F1-05/A", apartment: "F1-05", job: "J1", letter: "A", variant: "J1-A", status: "near", near: { hash: "dz1-x", agreement: 0.9123, approved: null, picture_url: "/api/studio/card_picture?card=R1&key=J1-F1-05-A.near" } },
    { design: "J1/F1-07/A", apartment: "F1-07", job: "J1", letter: "A", variant: "J1-A", status: "refused", why: "the plan is in polygon form (no cells)", near: null },
  ],
};

test("the archive card: four row kinds, the near duplicate's tick unticked, Add sends only the ticked ones", () => {
  const chat = normChat({ running: false, turns: [{ n: 3, at: "2026-10-18T10:00:00", user: "add floor 1", state: "done", reply: "Here is the card.",
    cards: [{ type: "archive", id: "R1", archive: CARD }, { type: "approval", id: "V1", approval: { id: "V1", turn: 3, state: "open", rows: [{ design: "J1/F1-02/A", apartment: "F1-02", job: "J1", variant: "J1-A" }] } }] }] }, "C:/p");
  const t = chat.turns[0];
  assert.equal(t.archive!.length, 1);
  assert.equal(t.approvals!.length, 1);
  assert.deepEqual(t.cards, []);
  const c = t.archive![0] as ArchiveCard;
  assert.deepEqual(c.rows.map((r) => rowWords(r)), [
    "new design",
    "already in the archive: recorded as one more use",
    "looks like an existing design (91 % the same)",
    "cannot be added: the plan is in polygon form (no cells)",
  ]);
  assert.deepEqual(nearRows(c).map((r) => r.design), ["J1/F1-05/A"]);
  // unticked by default: Add leaves the near duplicate out
  assert.deepEqual(addBody(c, new Set()), { card: "R1", near: [] });
  assert.equal(addSummary(c, new Set()), "Add 1 design, record 1 more use, leave 1 out");
  // ticked: Add sends it; a tick on a row that is no near duplicate is never sent
  assert.deepEqual(addBody(c, new Set(["J1/F1-05/A", "J1/F1-02/A", "J1/F1-07/A"])), { card: "R1", near: ["J1/F1-05/A"] });
  assert.equal(addSummary(c, new Set(["J1/F1-05/A"])), "Add 2 designs, record 1 more use");
  assert.equal(cardStateText(c), null);
  assert.match(cardStateText({ ...c, state: "adding" })!, /Adding/);
  assert.equal(cardStateText({ ...c, state: "done", results: [{ status: "new" }, { status: "exact" }, { status: "left_out" }] }), "Done: 1 added, 1 more use recorded, 1 left out.");
  assert.match(cardStateText({ ...c, state: "failed", results: [{ status: "new", problems: ["step 6 (measures): boom"] }] })!, /step 6 \(measures\): boom/);
});

test("Add and the approval card call the server with exactly the ticked ids and the card", async () => {
  const sent: { url: string; body: unknown }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { body?: string }) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    await api.archiveConfirm("C:/p", "R1", addBody(CARD as ArchiveCard, new Set(["J1/F1-05/A"])).near);
    await api.designApprove("C:/p", "J1/F1-02/A", true, "V1");
    await api.designApprove("C:/p", "J1/F1-02/A", false);
    await api.approvalDismiss("C:/p", "V1");
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(sent.map((s) => s.url.split("/").pop()), ["archive_confirm", "design_approve", "design_approve", "approval_dismiss"]);
  assert.deepEqual(sent[0].body, { folder: "C:/p", card: "R1", near: ["J1/F1-05/A"] });
  assert.deepEqual(sent[1].body, { folder: "C:/p", design: "J1/F1-02/A", approved: true, card: "V1" });
  assert.deepEqual(sent[2].body, { folder: "C:/p", design: "J1/F1-02/A", approved: false });
});

test("the direct placement's label and the archive check's kind", () => {
  assert.equal(agentLabel("placer", "none"), PLACER_LABEL);
  assert.equal(PLACER_LABEL, "Direct placement (no AI)");
  const agents: AgentInfo[] = [
    { name: "claude-code", models: ["opus", "sonnet"], model_labels: { opus: "Claude Opus", sonnet: "Claude Sonnet" } },
    { name: "placer", models: ["none"], model_labels: { none: "Direct placement (no AI)" }, kinds: ["archive"] },
  ];
  assert.deepEqual(agentChoices(agents, "archive").map((c) => c.label), ["Claude Opus", "Claude Sonnet", "Direct placement (no AI)"]);
  assert.deepEqual(agentChoices(agents, "design").map((c) => c.label), ["Claude Opus", "Claude Sonnet"]);
  assert.equal(KIND_LABEL.archive_check, "archive check");
});

// ── adding without the chat: the Options panel and the design sheet (src/ui/ArchiveAdd.tsx) ──

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
const ST = (o: Partial<ArchiveStatus>): ArchiveStatus => ({ design: "J8/F1-04/A", status: "new", why: "new design", in_archive: false, added_at: null, card: null, ...o });
const GEN = { kind: "generated", seed: 7, repair_mode: "none", complies: true };

test("a generated layout says so: the chip, the canvas badge and the check's words (the kind the fill writes: generated)", () => {
  assert.deepEqual(sourceChip(GEN), { text: "generated", title: "Generated by the Layout Generator" });
  assert.equal(sourceBadge(GEN), "generated");
  const r = { design: "J8/F1-04/A", apartment: "F1-04", job: "J8", letter: "A", variant: "J8-A", status: "new" } as ArchiveRow;
  assert.equal(cameFrom({ ...r, source: GEN }), "generated by the Layout Generator");
  assert.equal(cameFrom({ ...r, source: { kind: "stretched" } }), "stretched from an interior of the archive");
  assert.equal(cameFrom({ ...r, source: { kind: "project", variant: "J3-B", changed: true } }), "taken from J3-B of this project, adapted");
  assert.equal(cameFrom({ ...r, made: { kind: "edit", by: "human" } }), "drawn in the studio");
  assert.equal(cameFrom({ ...r, made: { kind: "archive", by: "agent", agent: "placer" } }), "placed by a fill");
  assert.equal(cameFrom({ ...r, made: { kind: "design", by: "agent", agent: "claude" } }), "designed by an agent of the studio");
});

test("the tags new and in archive, and the foot's line: nothing while not known or in the archive; a generated one says the next fill generates again; a refused one offers no Add", () => {
  assert.equal(variantOf("J8/F1-04/A"), "J8-A");
  assert.equal(archiveTag(undefined), null);
  assert.equal(archiveTag(ST({})), "new");
  assert.equal(archiveTag(ST({ status: "near" })), "new");
  assert.equal(archiveTag(ST({ status: "exact", in_archive: true })), "in archive");
  assert.equal(footLine("J8-A", undefined, true), null);
  assert.equal(footLine("J8-A", ST({ status: "exact", in_archive: true }), true), null);
  assert.deepEqual(footLine("J8-A", ST({}), true), { text: "J8-A is not in the archive: the next fill would generate again.", add: true });
  assert.deepEqual(footLine("J8-A", ST({}), false), { text: "J8-A is not in the archive.", add: true });
  assert.deepEqual(footLine("J8-A", ST({ status: "refused", why: "the plan is in polygon form (no cells)" }), false), { text: "J8-A cannot be added to the archive: the plan is in polygon form (no cells).", add: false });
  assert.equal(inArchiveText(ST({ in_archive: true })), "In the archive");
  assert.equal(inArchiveText(ST({ in_archive: true, added_at: "2026-12-16T09:30:00" })), "In the archive, 16 Dec");
});

test("the check in plain words: the question, each row, the counts of several; Add takes every look-alike as a near duplicate; only refused rows offer no Add", () => {
  const c = CARD as ArchiveCard;
  assert.equal(checkHeading(c), "Add 4 interiors to the archive?");
  assert.equal(checkHeading({ ...c, rows: [c.rows[0]] }), `Add ${c.rows[0].variant} to the archive?`);
  assert.equal(checkCounts(c), "1 new, 1 already in the archive, 1 looking like a stored one, 1 that cannot be added");
  assert.deepEqual(c.rows.map(checkWords), [
    "new design",
    "already in the archive: recorded as one more use",
    "looks like a stored one (91 % the same): it is added as a near duplicate",
    "cannot be added: the plan is in polygon form (no cells)",
  ]);
  assert.deepEqual(c.rows.map(checkSentence), [
    "It is a new design.",
    "It is already in the archive: Add records one more use.",
    "It looks like a stored one (91 % the same): it is added as a near duplicate.",
    "It cannot be added: the plan is in polygon form (no cells).",
  ]);
  assert.deepEqual(checkBody(c), { card: "R1", near: ["J1/F1-05/A"] });
  // a design with the drawing of another of the same check (the same interior on the floor above) is not "in the archive"
  const twin = { ...c.rows[0], design: "J1/F2-02/A", apartment: "F2-02", status: "exact", why: "the same drawing as J1/F1-02/A of this card: recorded as one more use" };
  assert.equal(checkWords(twin), "the same drawing as J1/F1-02/A: recorded as one more use");
  assert.equal(checkSentence(twin), "It is the same drawing as J1/F1-02/A: recorded as one more use.");
  assert.equal(checkCounts({ ...c, rows: [c.rows[0], twin, c.rows[1]] }), "1 new, 1 with the drawing of another of these, 1 already in the archive");
  assert.equal(canAdd(c), true);
  assert.equal(canAdd({ ...c, rows: [c.rows[3]] }), false);
});

test("the check as drawn: Add and Not now, never a tick; a refused design has no Add; adding and done say so in words", () => {
  const c = CARD as ArchiveCard;
  const ask = (card: ArchiveCard, o: Partial<ArchiveAsk> = {}): ArchiveAsk => ({ card, busy: false, error: null, ask: () => undefined, add: () => undefined, notNow: () => undefined, ...o });
  const one = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask({ ...c, rows: [{ ...c.rows[0], source: GEN }] }) }));
  assert.match(one, /<b class="sn-archadd-q">Add J1-A to the archive\?<\/b>/);
  assert.match(one, /It is a new design\./);
  assert.match(one, /Where it came from: generated by the Layout Generator\./);
  assert.match(one, /<button type="button" class="st-btn st-btn--ghost"[^>]*>Not now<\/button><button type="button" class="st-btn st-btn--primary"[^>]*>Add<\/button>/);
  const all = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask(c) }));
  assert.match(all, /Add 4 interiors to the archive\?/);
  assert.match(all, /1 new, 1 already in the archive, 1 looking like a stored one, 1 that cannot be added/);
  assert.equal([...all.matchAll(/<li data-status="/g)].length, 4);
  for (const html of [one, all]) assert.ok(!/checkbox|st-toggle|<input/.test(html), "no tick anywhere");
  const refused = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask({ ...c, rows: [c.rows[3]] }) }));
  assert.match(refused, /It cannot be added: the plan is in polygon form \(no cells\)\./);
  assert.match(refused, />Not now<\/button><\/span>/);
  assert.ok(!/>Add<\/button>/.test(refused), "no Add for a design that cannot be added");
  const adding = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask({ ...c, state: "adding" }) }));
  assert.match(adding, /role="status">Adding to the archive \.\.\.</);
  assert.ok(!/<button/.test(adding));
  const failed = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask({ ...c, state: "failed", results: [{ status: "failed", problems: ["step 6 (measures): boom"] }] }) }));
  assert.match(failed, /Finished with problems: step 6 \(measures\): boom/);
  const err = renderToStaticMarkup(createElement(ArchiveCheck, { a: ask(c, { error: "one card adds at most 48 designs, this one 50: split it" }) }));
  assert.match(err, /role="alert">one card adds at most 48 designs, this one 50: split it</);
});

test("the page asks the server itself: archive_ask with the designs, archive_status read only, archive_card while adding", async () => {
  const sent: { method: string; url: string; body: unknown }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { method?: string; body?: string }) => {
    sent.push({ method: init?.method ?? "GET", url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    await api.archiveAsk("C:/p", ["J8/F1-04/A"]);
    await api.archiveStatus("C:/p", ["J8/F1-04/A", "J8/F1-05/A"]);
    await api.archiveCard("C:/p", "R3");
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(sent.map((s) => `${s.method} ${s.url.split("/").pop()!.split("?")[0]}`), ["POST archive_ask", "POST archive_status", "GET archive_card"]);
  assert.deepEqual(sent[0].body, { folder: "C:/p", designs: ["J8/F1-04/A"] });
  assert.deepEqual(sent[1].body, { folder: "C:/p", designs: ["J8/F1-04/A", "J8/F1-05/A"] });
  assert.match(sent[2].url, /archive_card\?folder=C%3A%2Fp&card=R3$/);
});

test("the design sheet: a design approved before keeps its button to take the approval back, any other gets the archive's line (In the archive, or the one button Add to archive); no offer to approve on the sheet", () => {
  const sheet = src("ui/JobSheet.tsx");
  assert.equal([...sheet.matchAll(/\.approved \? <ApproveButton .*?\/> : <SheetArchive /g)].length, 2, "the plan card and the plan's details");
  assert.equal([...sheet.matchAll(/<ApproveButton /g)].length, 2, "nowhere else");
  const add = src("ui/ArchiveAdd.tsx");
  assert.match(add, />Add to archive<\/button>/);
  assert.match(add, /if \(status\.in_archive\) return <span className="sn-inarchive">\{inArchiveText\(status\)\}<\/span>;/);
  assert.ok(!/review/i.test(add) && !/checkbox/.test(add));
  // the button that withdraws is as it was
  assert.deepEqual(approveAction({ measured: true, approved: MARTIN }), { label: "Withdraw approval", approved: false });
});
