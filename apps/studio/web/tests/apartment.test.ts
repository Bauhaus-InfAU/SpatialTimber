// The designs of one apartment (AP20; src/studio/apartment.ts), on the `designs` answer in the shape designs.py gives it
// (`apartment_states`, with its `designs` list): the list as the canvas shows it (order, variant, title, agent, verdict,
// accepted now and before, faded with the reason, Accept or Replace on the previewed row only), a click (preview, end of
// the preview on the accepted one, the sheet for a design that does not fit or has no drawing), and the preview's life
// (kept while the selection is about its apartment, ended by another selection, by Accept, by a design that no longer
// fits after a reload).
import { test } from "node:test";
import assert from "node:assert/strict";
import { clickRow, designRows, designsButtonTitle, listOpenNext, previewShown, selectedApartment, settlePreview } from "../src/studio/apartment";
import type { Preview } from "../src/studio/apartment";
import type { AptDesigns, SelectionItem } from "../src/studio/contract";
import { normDesigns } from "../src/studio/normalize";

const placed = (n: number) => ({ placed: true, storey: 0, rooms: [{ key: `r${n}`, name: "Living", type: "living", rings: [], label: [0, 0] }], doors: [], grid_m: 0.625 });
const row = (id: string, o: Record<string, unknown> = {}) => {
  const [job, , letter] = id.split("/");
  return { id, job, letter, variant: `${job}-${letter}`, title: `Title of ${job}`, kind: "design", agent: { name: "claude-code", model: "opus" },
    finished: "2026-10-18T10:00:00", concept: null, verdict: null, valid: true, furniture_score: 70, picture: null, accepted: false,
    accepted_before: [], fits: true, why: null, ...o };
};

function answer(acceptedB: string | null, fitsC = true) {
  const a = "F1-02";
  return {
    subdivision: "S1",
    apartments: {
      [a]: {
        accepted: acceptedB ? { proposal: acceptedB, at: "2026-10-18T11:00:00", outline_key: "k1", job: "J2" } : null,
        drawing: acceptedB ? placed(9) : null,
        fits: acceptedB ? true : null,
        outline_key: "k1",
        history: [{ proposal: "J1/F1-02/A", at: "2026-10-18T09:00:00", until: "2026-10-18T11:00:00", outline_key: "k1" }],
        proposals: [
          { id: "J1/F1-02/A", job: "J1", drawing: placed(1), accepted: false },
          { id: "J2/F1-02/A", job: "J2", drawing: placed(2), accepted: false },
          { id: "J2/F1-02/B", job: "J2", drawing: placed(3), accepted: acceptedB === "J2/F1-02/B" },
          { id: "J3/F1-02/A", job: "J3", drawing: { placed: false, why: "the plan could not be drawn" }, accepted: false },
          { id: "J4/F1-02/A", job: "J4", drawing: placed(4), accepted: false },
        ],
        working: [],
        designs: [
          row("J4/F1-02/A", fitsC ? { verdict: "agree" } : { fits: false, why: "the outline of F1-02 has changed since J4 drew it" }),
          row("J3/F1-02/A", { agent: { name: "codex", model: null }, title: "Archive pick", kind: "archive" }),
          row("J2/F1-02/A"),
          row("J2/F1-02/B", { accepted: acceptedB === "J2/F1-02/B" }),
          row("J1/F1-02/A", { accepted_before: [{ at: "2026-10-18T09:00:00", until: "2026-10-18T11:00:00" }], title: "  " }),
        ],
      },
    },
  };
}

const A = "F1-02";
const sel = (apt: string, room: string | null = null): SelectionItem => ({ apartment: apt, room: room ? { key: room, name: room } : null, design: null } as SelectionItem);
const map = (acc: string | null, fitsC = true): Record<string, AptDesigns> => normDesigns(answer(acc, fitsC));

test("the list: the server's order, variant, title, agent, verdict, accepted now and before, faded with the reason", () => {
  const rows = designRows(map("J2/F1-02/B", false)[A], null, A);
  assert.deepEqual(rows.map((r) => r.id), ["J4/F1-02/A", "J3/F1-02/A", "J2/F1-02/A", "J2/F1-02/B", "J1/F1-02/A"]);
  assert.deepEqual(rows.map((r) => r.variant), ["J4-A", "J3-A", "J2-A", "J2-B", "J1-A"]);
  assert.deepEqual(rows.map((r) => r.title), ["Title of J4", "Archive pick", "Title of J2", "Title of J2", "J1"]);
  assert.deepEqual(rows.map((r) => r.agent), ["Claude Opus", "Codex Astra", "Claude Opus", "Claude Opus", "Claude Opus"]);
  assert.deepEqual(rows.map((r) => r.accepted), [false, false, false, true, false]);
  assert.deepEqual(rows.map((r) => r.before), [false, false, false, false, true]);
  assert.equal(rows[0].fits, false);
  assert.equal(rows[0].why, "the outline of F1-02 has changed since J4 drew it");
  assert.deepEqual(rows.map((r) => r.drawable), [false, false, true, true, true]);
  // no button without a preview
  assert.ok(rows.every((r) => r.action === null && !r.previewed));
  // an apartment without designs: an empty list
  assert.deepEqual(designRows(undefined, null, A), []);
});

test("a design without a review shows the tools' check; one whose job had a review keeps its verdict (DP25)", () => {
  const ans = answer(null);
  ans.apartments[A].designs[2] = row("J2/F1-02/A", { check: "valid, target met", target: true, reviewed: false });
  ans.apartments[A].designs[3] = row("J2/F1-02/B", { valid: false, target: false, check: "not valid", reviewed: false });
  const rows = designRows(normDesigns(ans)[A], null, A);
  assert.deepEqual(rows.map((r) => [r.verdict, r.check]), [
    ["agree", "valid, target not met"],
    [null, "valid, target not met"],
    [null, "valid, target met"],
    [null, "not valid"],
    [null, "valid, target not met"],
  ]);
  // the check decides nothing: a design that does not meet the target can be previewed and accepted like any other
  const pv = designRows(normDesigns(ans)[A], { apartment: A, proposal: "J2/F1-02/B" }, A).find((r) => r.previewed);
  assert.equal(pv?.action, "accept");
});

test("a click previews a design that fits, ends the preview on the accepted one, and opens the sheet otherwise", () => {
  const d = map("J2/F1-02/B", false)[A];
  assert.deepEqual(clickRow(d, A, "J2/F1-02/A"), { preview: { apartment: A, proposal: "J2/F1-02/A" }, sheet: null });
  assert.deepEqual(clickRow(d, A, "J1/F1-02/A"), { preview: { apartment: A, proposal: "J1/F1-02/A" }, sheet: null });   // an earlier design
  assert.deepEqual(clickRow(d, A, "J2/F1-02/B"), { preview: null, sheet: null });   // the accepted one
  assert.deepEqual(clickRow(d, A, "J4/F1-02/A"), { preview: null, sheet: { job: "J4", proposal: "J4/F1-02/A" } });   // does not fit
  assert.deepEqual(clickRow(d, A, "J3/F1-02/A"), { preview: null, sheet: { job: "J3", proposal: "J3/F1-02/A" } });   // no drawing
  assert.deepEqual(clickRow(d, A, "J9/F1-02/A"), { preview: null, sheet: null });
});

test("the previewed row offers Replace when another design is accepted, Accept when none is", () => {
  const pv: Preview = { apartment: A, proposal: "J1/F1-02/A" };
  const rows = designRows(map("J2/F1-02/B")[A], pv, A);
  assert.deepEqual(rows.map((r) => r.previewed), [false, false, false, false, true]);
  assert.deepEqual(rows.map((r) => r.action), [null, null, null, null, "replace"]);
  const none = designRows(map(null)[A], { apartment: A, proposal: "J4/F1-02/A" }, A);
  assert.deepEqual(none.map((r) => r.action), ["accept", null, null, null, null]);
  // a preview of another apartment marks nothing here
  assert.ok(designRows(map(null)[A], { apartment: "F1-03", proposal: "J4/F1-02/A" }, A).every((r) => !r.previewed && !r.action));
});

test("the preview is drawn in place of the accepted design and lasts while the selection is about its apartment", () => {
  const m = map("J2/F1-02/B");
  const pv: Preview = { apartment: A, proposal: "J2/F1-02/A" };
  assert.deepEqual(previewShown(pv, m), { apartment: A, design: "J2/F1-02/A", drawing: placed(2) });
  assert.equal(previewShown(null, m), null);
  assert.equal(selectedApartment([sel(A)]), A);
  assert.equal(selectedApartment([sel(A, "r2"), sel(A)]), A);
  assert.equal(selectedApartment([sel(A), sel("F1-03")]), null);
  assert.equal(selectedApartment([]), null);
  // kept: the apartment, or a room of it (a comment pinned there names the previewed design)
  assert.equal(settlePreview(pv, [sel(A)], m), pv);
  assert.equal(settlePreview(pv, [sel(A, "r2")], m), pv);
  // left: another apartment, two apartments, nothing selected (Escape, the list's close)
  assert.equal(settlePreview(pv, [sel("F1-03")], m), null);
  assert.equal(settlePreview(pv, [sel(A), sel("F1-03")], m), null);
  assert.equal(settlePreview(pv, [], m), null);
  assert.equal(settlePreview(null, [sel(A)], m), null);
});

test("Accept ends the preview (the canvas shows the design as accepted); a design that no longer fits ends it too", () => {
  const pv: Preview = { apartment: A, proposal: "J4/F1-02/A" };
  assert.equal(settlePreview(pv, [sel(A)], map("J2/F1-02/B")), pv);
  // after Accept the reload says J4/F1-02/A is accepted
  const after = normDesigns(answer("J2/F1-02/B"));
  after[A] = { ...after[A], accepted: "J4/F1-02/A", designs: after[A].designs!.map((r) => ({ ...r, accepted: r.id === "J4/F1-02/A" })) };
  assert.equal(settlePreview(pv, [sel(A)], after), null);
  // after a reload the design no longer fits
  assert.equal(settlePreview(pv, [sel(A)], map("J2/F1-02/B", false)), null);
  // the preview of a design that is gone from the list
  assert.equal(settlePreview({ apartment: A, proposal: "J9/F1-02/A" }, [sel(A)], map(null)), null);
});

// AP64: the list on demand, from the designs button beside the design sheet icon
test("AP64: the list stays open while the architect moves from one apartment to another, and is closed by deselecting or entering", () => {
  const apt = (a: string): SelectionItem => ({ apartment: a, room: null, design: null });
  const room = (a: string, key: string): SelectionItem => ({ apartment: a, room: { key, name: "Bedroom" }, design: null });
  assert.equal(listOpenNext(false, [apt("F1-02")], null), false, "selecting an apartment does not open the list");
  assert.equal(listOpenNext(true, [apt("F1-03")], null), true, "open: another single apartment keeps it open (browsing)");
  assert.equal(listOpenNext(true, [room("F1-03", "b")], null), true, "open: a room of one apartment keeps it open");
  assert.equal(listOpenNext(true, [apt("F1-03"), room("F1-03", "b")], null), true, "the apartment and a room of it: still one apartment");
  assert.equal(listOpenNext(true, [], null), false, "deselecting everything closes it");
  assert.equal(listOpenNext(true, [apt("F1-02"), apt("F1-03")], null), false, "two apartments: closed");
  assert.equal(listOpenNext(true, [apt("F1-03")], "F1-03"), false, "entering the apartment closes it");
  // after a close the next selection starts closed
  const after = listOpenNext(listOpenNext(true, [], null), [apt("F1-04")], null);
  assert.equal(after, false);
});

test("AP64: the designs button's title names the apartment and its number of designs, and what a click does", () => {
  assert.equal(designsButtonTitle("F2-03", 3, false), "Designs of F2-03 (3): browse and preview");
  assert.equal(designsButtonTitle("F2-03", 3, true), "Designs of F2-03 (3): close the list (Esc)");
});
