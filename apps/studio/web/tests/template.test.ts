// ui's template parts in the studio (bdd5590, 2026-12-13): the How it works content keeps the lengths ui's format names
// (ui/src/how.tsx, `HowItWorks`), the links keep the rule "no real address, state coming", and Start over asks in one
// sentence. The texts' sources are in apps/studio/HOW.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STUDIO_HOW, STUDIO_STAGES } from "../src/how";
import { STUDIO_LINKS } from "../src/links";
import { START_OVER_ASK } from "../src/studio/startOver";

const atMost = (s: string, n: number, what: string) => assert.ok(s.length <= n, `${what}: ${s.length} > ${n}: ${s}`);

test("How it works keeps ui's lengths and counts (the detailed page, HowPage)", () => {
  const h = STUDIO_HOW;
  atMost(h.headline, 60, "headline");
  atMost(h.lead ?? "", 400, "lead");
  assert.equal(h.kind, "Procedure");
  assert.ok(h.sections.length >= 4 && h.sections.length <= 8, "4 to 8 sections");
  for (const x of h.sections) { atMost(x.title, 40, "section title"); atMost(x.short ?? "", 24, "section short"); }
  assert.ok(STUDIO_STAGES.length >= 4 && STUDIO_STAGES.length <= 8, "4 to 8 stages");
  for (const st of STUDIO_STAGES) {
    atMost(st.title, 40, "stage title");
    atMost(st.text, 500, "stage text");
    assert.ok((st.steps ?? []).length >= 3 && (st.steps ?? []).length <= 6, `${st.title}: 3 to 6 steps`);
    for (const t of st.steps ?? []) atMost(t, 120, "step");
    assert.ok((st.measured ?? []).length >= 1 && (st.measured ?? []).length <= 4, `${st.title}: 1 to 4 measured`);
    for (const m of st.measured ?? []) { atMost(m.label, 28, "measured label"); atMost(m.value, 40, "measured value"); atMost(m.note ?? "", 120, "measured note"); }
    assert.ok(!/\u2014/.test(st.text + (st.steps ?? []).join("")), "no em dash");
  }
});

test("a link is live only with a real address; the rest stay coming", () => {
  for (const l of STUDIO_LINKS) atMost(l.title, 100, "link title");
  assert.ok(STUDIO_HOW.sources.some((l) => l.kind === "paper" && l.state === "live"), "the published paper is a source");
  for (const l of [...STUDIO_LINKS, ...STUDIO_HOW.sources]) {
    if (l.state === "live") assert.match(l.url ?? "", /^https:\/\//, l.title);
    else assert.equal(l.url, undefined, l.title);
    if (l.address?.includes("[")) assert.equal(l.state, "coming", l.title);
  }
});

test("no person is named in the page's texts", () => {
  const all = JSON.stringify({ lead: STUDIO_HOW.lead, titles: STUDIO_HOW.sections.map((x) => x.title), stages: STUDIO_STAGES.map(({ figure: _f, ...st }) => st), links: STUDIO_LINKS }) + START_OVER_ASK;
  for (const name of ["Bielik", "Zhang", "König", "Osintseva", "Schäferling", "Schneider", "Valasek"]) assert.ok(!all.includes(name), name);
});

test("Start over asks in one sentence", () => {
  assert.equal(START_OVER_ASK.split(/[.!?](\s|$)/).filter((s) => s && s.trim()).length, 1);
});
