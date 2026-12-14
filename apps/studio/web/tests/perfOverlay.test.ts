// Design performance on the canvas (PERFORMANCE.md 5, AP40; package P3; src/studio/perfOverlay.ts and the overlay line
// src/ui/usePerfOverlay.ts) on P1's golden answers (fixtures/perf/overlay.json: the architect's project, a copy, subdivision S2,
// 21 apartments, 9 with an accepted design; `building` every row over the building, `one_F2-01` some rows over F2-01,
// `edit_F2-01` the editor's draft overlay of F2-01) and F1-04's (fixtures/perf/f1-04.json, the copy's subdivision S4).
// Checked: the legend counted as the server counts it; what is drawn per zoom level (zoomed out the tag words, no items;
// zoomed in every item and the labels of their texts); the floors' offset; the mirrored F1-07 placed inside its own
// outline, its facade on its outline, the edges of its graph between its rooms' nodes; the draft's swap (parity with the
// route's own answer, the focus too, and a changed draft counted again); the overlay line (one at a time, a pinned row
// giving way to an expanded one). Since the second round (PERFORMANCE.md 8, AP46; H123): the items are areas, lines,
// nodes, the entrance and dots in one dark grey (the tests of tints, outlined rooms, paths and wall segments changed with
// them), the focus and the lit units (a hovered or held bar), the rounded geometry, the graphs of F1-04.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { againMs, cornersOf, drawingOf, labelWidth, legendWords, litByApartment, litOf, overlayBody, overlayOf, placeItem, placeOf, placesOf, roundedLine, roundedRing, scopeFor, selectionFor, spreadLabels, tagWords, withDraft } from "../src/studio/perfOverlay";
import type { AptPlace, PlaceModel, XY } from "../src/studio/perfOverlay";
import type { EditOverlay, PerfOverlayAnswer, PerfOverlayItem, PerfPoint } from "../src/studio/contract";
import { closeOverlay, holdBar, hoverBar, overlayLineNow, pinLine, refreshHeld, releaseBar, resetOverlayLine, setLine, setScope, shownLine, subscribeOverlayLine, togglePin } from "../src/ui/usePerfOverlay";

const here = path.dirname(fileURLToPath(import.meta.url));
const F104 = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "f1-04.json"), "utf8")) as { overlay: Record<string, PerfOverlayAnswer> };
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "overlay.json"), "utf8")) as {
  building: Record<string, PerfOverlayAnswer>;
  "one_F2-01": Record<string, PerfOverlayAnswer>;
  "edit_F2-01": EditOverlay;
};
const B = fx.building;
const ONE = fx["one_F2-01"];
const EDIT = fx["edit_F2-01"];
const answers = (): [string, PerfOverlayAnswer][] => [...Object.entries(B).map(([k, a]) => [`building ${k}`, a] as [string, PerfOverlayAnswer]), ...Object.entries(ONE).map(([k, a]) => [`F2-01 ${k}`, a] as [string, PerfOverlayAnswer])];

// The outlines of S2 as the canvas holds them (scratch/H102/project/subdivisions/S2/subdivision.json, floors[].units[]):
// F1-07 (unit f0-167, floor 0, its brief's frame mirrored: sy = -1) and F2-01 (unit f1-189, floor 1). The other
// apartments get a box around their items (a stand-in: only the two real ones are checked against their outline).
const REAL: Record<string, { floor: number; ring: XY[] }> = {
  "F1-07": { floor: 0, ring: [[10, -2.5], [13.125, -2.5], [13.125, -10], [20, -10], [20, 3.75], [10, 3.75]] },
  "F2-01": { floor: 1, ring: [[-20, -2.5], [-11.875, -2.5], [-11.875, 3.75], [-20, 3.75]] },
};
/** The stack's offset between floors (any number: each floor's copy moves by it). */
const OFFSET = 20;

function pointsOf(it: PerfOverlayItem): PerfPoint[] {
  switch (it.draw) {
    case "area":
      return [...it.rings.flat(), it.at];
    case "line":
    case "dots":
      return it.points;
    case "node":
    case "entrance":
    case "label":
      return [it.at];
    default:
      return [];
  }
}

/** A canvas model holding every apartment of the building answers, on its floor. */
function modelOf(): PlaceModel {
  const all = B.check.apartments;
  const floors = [...new Set(all.map((a) => a.floor ?? 0))].sort((a, b) => a - b);
  const items = Object.values(B).flatMap((a) => a.items);
  const ringOf = (apt: string): XY[] => {
    if (REAL[apt]) return REAL[apt].ring;
    const pts = items.filter((it) => it.apartment === apt).flatMap(pointsOf);
    if (!pts.length) return [[0, 0], [1, 0], [1, 1], [0, 1]];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  };
  return {
    offset: OFFSET,
    layouts: floors.map((f) => ({ floor: f, units: all.filter((a) => (a.floor ?? 0) === f).map((a) => ({ id: `u-${a.apartment}`, rings: [ringOf(a.apartment).map(([x, y]) => ({ x, y }))] })) })),
    apartments: all.map((a) => ({ id: a.apartment, floor: a.floor ?? 0, unitId: `u-${a.apartment}` })),
  };
}
const MODEL = modelOf();
const PLACES: Record<string, AptPlace> = placesOf(MODEL, B.check.scope.apartments);

const EPS = 1e-6;
/** On a segment (within EPS). */
function onSeg(p: PerfPoint | XY, a: XY, b: XY): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) < EPS;
}
const edgesOf = (r: XY[]): [XY, XY][] => r.map((p, i) => [p, r[(i + 1) % r.length]] as [XY, XY]);
/** Inside the ring or on its edge. */
function inOrOn(p: PerfPoint | XY, r: XY[]): boolean {
  if (edgesOf(r).some(([a, b]) => onSeg(p, a, b))) return true;
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  }
  return inside;
}

// ── the legend ──

test("the legend is counted as the server counts it, for every golden answer (13 rows over the building, 5 over F2-01)", () => {
  const all = answers();
  assert.equal(all.length, 13 + 5);
  for (const [name, a] of all) {
    assert.equal(legendWords(a.title, a.line, a.apartments, a.issues), a.legend, name);
    assert.equal(overlayOf(a).legend, a.legend, name);
  }
  assert.equal(B.check.legend, "Check: 2 not valid");
  assert.equal(B["zoning-paths"].legend, "Separation of day and sleeping zones: 2 apartments");
  assert.equal(ONE["zoning-paths"].legend, "Separation of day and sleeping zones: 1 apartment");
});

// ── placing ──

test("each apartment is placed on its floor's copy: the outline moves by the floor's offset, its items too", () => {
  const f107 = placeOf(MODEL, "F1-07")!;
  const f201 = placeOf(MODEL, "F2-01")!;
  assert.equal(f107.dy, 0);
  assert.equal(f201.dy, OFFSET);
  assert.deepEqual(f201.box, { minX: -20, minY: -2.5 + OFFSET, maxX: -11.875, maxY: 3.75 + OFFSET });
  assert.equal(placeOf(MODEL, "F9-99"), null);
  assert.equal(Object.keys(PLACES).length, 21);
  const it = B["zoning-paths"].items.find((x) => x.apartment === "F2-01" && x.draw === "line")!;
  const moved = placeItem(it, f201.dy);
  assert.equal(moved.draw, "line");
  if (moved.draw === "line" && it.draw === "line") assert.deepEqual(moved.points, it.points.map(([x, y]) => [x, y + OFFSET]));
  const node = B["door-depth"].items.find((x) => x.apartment === "F2-01" && x.draw === "node")!;
  const mn = placeItem(node, f201.dy);
  if (mn.draw === "node" && node.draw === "node") assert.deepEqual(mn.at, [node.at[0], node.at[1] + OFFSET]);
});

test("the mirrored F1-07 (sy = -1) is placed right: every item inside its own outline, its facade on its outline, its graph's edges between its nodes", () => {
  const ring = REAL["F1-07"].ring;
  let n = 0;
  for (const [line, a] of Object.entries(B)) {
    const d = drawingOf(overlayOf(a), PLACES, 1);
    for (const it of d.items.filter((x) => x.apartment === "F1-07")) {
      for (const p of pointsOf(it)) assert.ok(inOrOn(p, ring), `${line} ${it.draw} ${JSON.stringify(p)} outside F1-07`);
      n++;
    }
    for (const l of d.labels.filter((x) => x.apartment === "F1-07")) assert.ok(inOrOn(l.at, ring), `${line} label ${l.text}`);
  }
  assert.ok(n >= 15, `F1-07 has ${n} items over the rows`);
  // its facade (Daylight in bathrooms and WCs) lies on the outline's edges, not inside
  const fac = drawingOf(overlayOf(B["wet-rooms-outside-wall"]), PLACES, 1).items.filter((x) => x.apartment === "F1-07" && x.draw === "line" && x.room === null);
  assert.ok(fac.length >= 1);
  for (const f of fac) for (const p of f.draw === "line" ? f.points : []) assert.ok(edgesOf(ring).some(([a, b]) => onSeg(p, a, b)), `facade point ${p} off the outline`);
  // the edges of Sleeping beside the day zone join the nodes of its rooms (their label points)
  const bes = B["sleeping-beside-day-zone"].items.filter((x) => x.apartment === "F1-07");
  const nodes = new Set(bes.filter((x) => x.draw === "node").map((x) => (x.draw === "node" ? x.at.join(",") : "")));
  const edges = bes.filter((x) => x.draw === "line");
  assert.ok(edges.length >= 3 && nodes.size >= 5);
  for (const e of edges) if (e.draw === "line") assert.ok(nodes.has(e.points[0].join(",")) && nodes.has(e.points[e.points.length - 1].join(",")), "an edge from node to node");
});

test("F2-01 on floor 2 is drawn on its floor's copy, inside its outline there and outside the floor below", () => {
  const ring = REAL["F2-01"].ring.map(([x, y]) => [x, y + OFFSET] as XY);
  const below = REAL["F2-01"].ring;
  let n = 0;
  for (const a of Object.values(B)) {
    for (const it of drawingOf(overlayOf(a), PLACES, 2).items.filter((x) => x.apartment === "F2-01")) {
      for (const p of pointsOf(it)) {
        assert.ok(inOrOn(p, ring), `${a.line} ${it.draw} ${p}`);
        assert.ok(!inOrOn(p, below), `${a.line} ${it.draw} ${p} left on the floor below`);
      }
      n++;
    }
  }
  assert.ok(n >= 15, `F2-01 has ${n} items`);
});

// ── per zoom level ──

test("zoomed out: every apartment of the scope with its value for the tag, no colours; no items, no labels", () => {
  for (const [line, a] of Object.entries(B)) {
    const d = drawingOf(overlayOf(a), PLACES, 0);
    assert.equal(d.items.length, 0, line);
    assert.equal(d.labels.length, 0, line);
    if (!a.overlay) {
      assert.equal(d.apartments.length, 0, `${line} has no overlay`);
      continue;
    }
    assert.equal(d.apartments.length, 21, line);
    for (const x of d.apartments.filter((y) => y.state === "ok")) assert.equal(x.words, a.apartments.find((y) => y.apartment === x.apartment)!.words, `${line} ${x.apartment}`);
    assert.ok(d.apartments.every((x) => !("tint" in x)), "AP46: no tints on the plan");
  }
  const chk = drawingOf(overlayOf(B.check), PLACES, 0).apartments;
  assert.deepEqual(chk.filter((x) => x.words === "not valid").map((x) => x.apartment), ["F1-05", "F1-07"]);
  assert.equal(chk.filter((x) => x.words === "valid").length, 7);
  assert.equal(chk.filter((x) => x.words === null).length, 12, "the undesigned: no words (their hatch is the canvas's)");
});

test("zoomed in (rooms, and furniture likewise): every item drawn, a label for each text (a room's, an area's m², a node's doors), none for a way", () => {
  for (const detail of [1, 2] as const) {
    for (const [line, a] of Object.entries(B)) {
      const d = drawingOf(overlayOf(a), PLACES, detail);
      assert.equal(d.items.length, a.items.length, `${line} at ${detail}`);
      const texts = a.items.filter((x) => x.draw === "label" || x.draw === "apartment" || ((x.draw === "area" || x.draw === "node") && x.text)).length;
      assert.equal(d.labels.length, texts, `${line} labels`);
      for (const l of d.labels) if (l.index !== null) assert.equal(l.issue, a.issues[l.index], `${line} ${l.text}`);
    }
  }
  const chk = drawingOf(overlayOf(B.check), PLACES, 1);
  assert.deepEqual(chk.labels.map((l) => `${l.apartment} ${l.room?.name}: ${l.text}`).slice(0, 2), ["F1-05 Open kitchen: 5.9 m², at least 6 m²", "F1-05 Studio: 1.88 m wide, at least 2.5 m"]);
  // a way has no words on the plan: the panel lists its issue
  const sep = drawingOf(overlayOf(B["zoning-paths"]), PLACES, 1);
  assert.equal(sep.labels.length, 0);
  assert.ok(sep.items.filter((x) => x.draw === "line").every((x) => x.draw === "line" && x.arrow));
  // the dark floor says its m² on the area, a node of the access graph its doors from the entrance, beside the node
  const dark = drawingOf(overlayOf(B["daylight-depth"]), PLACES, 1).labels;
  assert.ok(dark.length === 15 && dark.every((l) => l.nudge === "none" && / m²$/.test(l.text)));
  const priv = drawingOf(overlayOf(B["door-depth"]), PLACES, 1).labels;
  assert.ok(priv.length === 37 && priv.every((l) => l.nudge === "node" && /^\d+$/.test(l.text)));
  // a line without an overlay draws nothing at any level
  for (const detail of [0, 1, 2] as const) assert.deepEqual(drawingOf(overlayOf(B["hall-share"]), PLACES, detail).items, []);
});

test("faded: a value of an older tool version, a draft being dragged; measured after saving: no items and its words", () => {
  const a = B["walk-through-rooms"];
  const stale = { ...a, apartments: a.apartments.map((x) => (x.apartment === "F1-02" ? { ...x, stale: true } : x)) };
  const d = drawingOf(overlayOf(stale), PLACES, 1);
  assert.ok(d.items.filter((x) => x.apartment === "F1-02").every((x) => x.faded));
  assert.ok(d.items.filter((x) => x.apartment !== "F1-02").every((x) => !x.faded));
  const after = drawingOf(overlayOf(a), PLACES, 1, { after: new Set(["F1-02"]) });
  assert.equal(after.items.filter((x) => x.apartment === "F1-02").length, 0);
  assert.equal(after.items.length, a.items.filter((x) => x.apartment !== "F1-02").length);
  const f102 = after.apartments.find((x) => x.apartment === "F1-02")!;
  assert.equal(f102.words, "after saving");
  assert.ok(after.labels.some((l) => l.apartment === "F1-02" && l.text === "measured after saving"));
  assert.equal(tagWords({ ...a.apartments[0], state: "not applicable" }), "n/a");
  assert.equal(tagWords({ ...a.apartments[0], state: "computing" }), "measuring");
  assert.equal(tagWords({ ...a.apartments[0], state: "no design" }), null);
});

// ── the draft's swap ──

const stripIssue = (it: PerfOverlayItem) => {
  const { issue: _i, ...rest } = it;
  return rest;
};

test("the draft's swap with the editor's overlay of the same plan gives the route's own items, issues and legend (parity of the two routes)", () => {
  for (const [line, a] of Object.entries(B)) {
    const el = EDIT.lines[line];
    const ov = withDraft(a, EDIT);
    if (!el || !a.overlay) {
      assert.equal(ov.draft, null, line);
      continue;
    }
    assert.equal(ov.draft, "F2-01", line);
    assert.equal(ov.items.length, a.items.length, line);
    assert.deepEqual(ov.items.filter((x) => x.apartment === "F2-01").map(stripIssue), a.items.filter((x) => x.apartment === "F2-01").map(stripIssue), line);
    // every item still points to an issue of its own apartment with the same words
    const words = (o: { items: PerfOverlayItem[]; issues: { words: string }[] }) => o.items.map((x) => (x.issue === null ? null : o.issues[x.issue].words)).sort();
    assert.deepEqual(words(ov), words(a), line);
    assert.equal(ov.legend, a.legend, line);
    const apt = ov.apartments.find((x) => x.apartment === "F2-01")!;
    assert.deepEqual([apt.draft, apt.design, apt.value, apt.words, apt.mark], [true, "draft", el.value, el.words, el.mark], line);
    // the focus too: the others' as the answer has them, the draft's from the editor's check
    assert.deepEqual(ov.focus.filter((f) => f.apartment === "F2-01"), a.focus.filter((f) => f.apartment === "F2-01"), `${line} focus`);
    assert.equal(ov.focus.length, a.focus.length, line);
  }
});

test("a changed draft takes F2-01's place: the architect's step removes the walk through the living room to the kitchen and the bedroom", () => {
  // the draft after a step: F2-01's issues of Separation and Walk-through gone (the items with them), the rest as checked
  const fixed: EditOverlay = JSON.parse(JSON.stringify(EDIT));
  for (const line of ["zoning-paths", "walk-through-rooms"]) {
    const el = fixed.lines[line];
    el.items = el.items.filter((x) => x.issue === null);
    el.issues = [];
    el.value = 0;
    el.words = "0";
    el.mark = "good";
  }
  const sep = withDraft(B["zoning-paths"], fixed);
  assert.equal(sep.legend, "Separation of day and sleeping zones: 1 apartment");
  // the others' items as the answer has them; F2-01's are the draft's left (AP46: the entrance and the ways that meet stay)
  assert.deepEqual(sep.items.filter((x) => x.apartment !== "F2-01"), B["zoning-paths"].items.filter((x) => x.apartment !== "F2-01"));
  assert.deepEqual(sep.items.filter((x) => x.apartment === "F2-01").map((x) => x.issue), fixed.lines["zoning-paths"].items.map(() => null));
  assert.deepEqual(sep.issues.map((x) => x.apartment), ["F1-02"]);
  const wt = withDraft(B["walk-through-rooms"], fixed);
  assert.equal(wt.legend, "Walk-through rooms: 3 apartments");
  for (const it of wt.items) if (it.issue !== null) assert.equal(wt.issues[it.issue].apartment, it.apartment);
  const z0 = drawingOf(wt, PLACES, 0).apartments.find((x) => x.apartment === "F2-01")!;
  assert.deepEqual([z0.words, z0.draft], ["0", true]);
  // the draft being dragged or checked again: its items fade, the others do not
  const d = drawingOf(withDraft(B["daylight-depth"], fixed), PLACES, 1, { fade: new Set(["F2-01"]) });
  assert.ok(d.items.some((x) => x.apartment === "F2-01"));
  for (const it of d.items) assert.equal(it.faded, it.apartment === "F2-01", `${it.apartment} ${it.draw}`);
  // moved in the draft: F2-01's dark floor one cell to the east, drawn where the draft has it
  const moved: EditOverlay = JSON.parse(JSON.stringify(EDIT));
  for (const it of moved.lines["daylight-depth"].items) if (it.draw === "area") it.rings = it.rings.map((r) => r.map(([x, y]) => [x + 0.625, y] as PerfPoint));
  const dm = drawingOf(withDraft(B["daylight-depth"], moved), PLACES, 1).items.filter((x) => x.apartment === "F2-01" && x.draw === "area");
  const orig = B["daylight-depth"].items.filter((x) => x.apartment === "F2-01" && x.draw === "area");
  assert.equal(dm.length, orig.length);
  dm.forEach((it, i) => {
    const o = orig[i];
    if (it.draw === "area" && o.draw === "area") assert.deepEqual(it.rings, o.rings.map((r) => r.map(([x, y]) => [x + 0.625, y + OFFSET])));
  });
});

test("no swap without a draft overlay, for a row it has not, or when the edited apartment is not in the scope", () => {
  const a = B["walk-through-rooms"];
  assert.equal(withDraft(a, null).draft, null);
  assert.equal(withDraft(B["hall-share"], EDIT).draft, null);
  const other: PerfOverlayAnswer = { ...a, scope: { ...a.scope, apartments: a.scope.apartments.filter((x) => x !== "F2-01") }, apartments: a.apartments.filter((x) => x.apartment !== "F2-01"), items: a.items.filter((x) => x.apartment !== "F2-01"), issues: a.issues.filter((x) => x.apartment !== "F2-01") };
  const ov = withDraft(other, EDIT);
  assert.equal(ov.draft, null);
  assert.equal(ov.items.length, other.items.length);
  // the F2-01 answer of one apartment takes the draft too
  assert.equal(withDraft(ONE["walk-through-rooms"], EDIT).draft, "F2-01");
});

// ── labels that would cover each other ──

test("labels are spread so none covers another: the first keeps its place, the next moves to the nearest free place below or above", () => {
  // F1-05's two Check labels zoomed in (seen in the browser try): 41 px apart, each wider than that
  const kitchen = { x: 300, y: 200, w: labelWidth("5.9 m², at least 6 m²"), h: 16 };
  const studio = { x: 341, y: 200, w: labelWidth("1.88 m wide, at least 2.5 m"), h: 16 };
  assert.ok(kitchen.w > 41 && studio.w > 41);
  const [a, b] = spreadLabels([kitchen, studio]);
  assert.deepEqual(a, { x: 300, y: 200 });
  assert.deepEqual(b, { x: 341, y: 218 }, "one height and the gap below");
  // a third in the same place goes above, a fourth two steps below
  const four = spreadLabels([kitchen, studio, { ...kitchen }, { ...kitchen }]);
  assert.deepEqual(four.map((p) => p.y), [200, 218, 182, 236]);
  // labels apart stay where they are
  assert.deepEqual(spreadLabels([kitchen, { ...studio, x: 600 }]), [{ x: 300, y: 200 }, { x: 600, y: 200 }]);
  // none of the spread boxes overlaps another
  const many = Array.from({ length: 9 }, (_, i) => ({ x: 400 + (i % 3) * 20, y: 300, w: 120, h: 16 }));
  const got = spreadLabels(many);
  for (let i = 0; i < got.length; i++) for (let j = i + 1; j < got.length; j++) assert.ok(Math.abs(got[i].y - got[j].y) >= 16 || Math.abs(got[i].x - got[j].x) >= 120, `${i} ${j}`);
  // one that finds no free place within its tries keeps its own place
  const crowd = [...Array.from({ length: 3 }, (_, k) => ({ x: 0, y: (k - 1) * 18, w: 50, h: 16 })), { x: 0, y: 0, w: 50, h: 16 }];
  assert.deepEqual(spreadLabels(crowd, 2, 1)[3], { x: 0, y: 0 });
  assert.equal(labelWidth("x".repeat(100)), 240);
});

// ── selecting from a label, the request ──

test("a label selects its room for the chat; Shift adds it once", () => {
  const l = { apartment: "F2-01", room: { key: "a", name: "Living room" } };
  assert.deepEqual(selectionFor(l, "J8/F2-01/A", [], false), [{ apartment: "F2-01", room: { key: "a", name: "Living room" }, design: "J8/F2-01/A" }]);
  const cur = [{ apartment: "F1-02", room: null, design: "J5/F1-02/A" }];
  assert.deepEqual(selectionFor(l, "J8/F2-01/A", cur, false).length, 1);
  const two = selectionFor(l, "J8/F2-01/A", cur, true);
  assert.deepEqual(two.map((x) => x.apartment), ["F1-02", "F2-01"]);
  assert.deepEqual(selectionFor(l, "J8/F2-01/A", two, true).length, 2);
  assert.deepEqual(selectionFor({ apartment: "F1-05", room: null }, null, [], false), [{ apartment: "F1-05", room: null, design: null }]);
});

test("the request: the panel's scope, else the selection, else the building; the preview and the draft as the panel sends them", () => {
  assert.deepEqual(scopeFor(null, []), { building: true });
  assert.deepEqual(scopeFor(null, [{ apartment: "F2-01" }, { apartment: "F2-01" }, { apartment: "F1-02" }]), { apartments: ["F2-01", "F1-02"] });
  assert.deepEqual(scopeFor({ floor: 1 }, [{ apartment: "F2-01" }]), { floor: 1 });
  assert.equal(overlayBody({ folder: "p", subdivision: "S2", line: null, scope: { building: true }, preview: null, draft: null }), null);
  assert.equal(overlayBody({ folder: null, subdivision: "S2", line: "check", scope: { building: true }, preview: null, draft: null }), null);
  assert.deepEqual(overlayBody({ folder: "p", subdivision: "S2", line: "check", scope: { floor: 0 }, preview: { apartment: "F2-01", proposal: "J9/F2-01/B" }, draft: "F1-02" }), {
    folder: "p", subdivision: "S2", line: "check", scope: { floor: 0 }, preview: { apartment: "F2-01", design: "J9/F2-01/B" }, draft: "F1-02",
  });
  assert.equal(againMs(B.check), null);
  assert.equal(againMs({ ...B.check, computing: 2 }), 1500);
  assert.equal(againMs({ ...B.check, stale: 1 }), 1500);
});

// ── the overlay line ──

test("one overlay at a time: the expanded row's, else the pinned one, which gives way while another row is expanded and comes back; the cross closes both", () => {
  resetOverlayLine();
  let told = 0;
  const off = subscribeOverlayLine(() => told++);
  assert.equal(shownLine(), null);
  pinLine("daylight-depth");
  assert.equal(shownLine(), "daylight-depth");
  setLine("zoning-paths");
  assert.equal(shownLine(), "zoning-paths");
  setLine(null);
  assert.equal(shownLine(), "daylight-depth", "the pinned row comes back");
  togglePin("daylight-depth");
  assert.equal(overlayLineNow().pinned, null);
  togglePin("check");
  setLine("walk-through-rooms");
  closeOverlay();
  assert.deepEqual([overlayLineNow().expanded, overlayLineNow().pinned, shownLine()], [null, null, null]);
  const before = told;
  setScope({ floor: 1 });
  setScope({ floor: 1 });
  assert.equal(told, before + 1, "the same scope again tells no one");
  assert.deepEqual(overlayLineNow().scope, { floor: 1 });
  off();
  resetOverlayLine();
});

// ── the second round (AP46): the focus, the lit units, the rounded geometry, F1-04's graphs ──

test("what keeps its colour: a hovered or held bar's units, else the shown row's focus; nothing while no row and no bar", () => {
  const sep = overlayOf(B["zoning-paths"]);
  assert.equal(litOf(null, null), null);
  assert.deepEqual(litOf(null, sep)!.slice(0, 2), [{ apartment: "F1-02", room: "b" }, { apartment: "F1-02", room: "a" }]);
  assert.equal(litOf(null, sep)!.length, B["zoning-paths"].focus.length);
  assert.equal(litOf(null, overlayOf(B["hall-share"])), null, "a row without an overlay lights nothing by itself");
  const bar = [{ apartment: "F1-04", room: null }];
  assert.deepEqual(litOf(bar, sep), bar, "a bar's units win over the focus");
  assert.deepEqual(litOf(bar, null), bar, "a bar of a line without an overlay (Circulation share) lights its apartments too");
  assert.deepEqual(litOf([], sep), [], "an empty bar lights nothing: everything fades");
  const by = litByApartment([{ apartment: "A", room: "a" }, { apartment: "A", room: "b" }, { apartment: "B", room: null }, { apartment: "B", room: "c" }]);
  assert.deepEqual([...(by.get("A") as Set<string>)].sort(), ["a", "b"]);
  assert.equal(by.get("B"), "all");
  // the focus of each line is what the design names (PERFORMANCE.md 8.4): Dark area the rooms with dark floor and their
  // open kitchens, the graphs their units
  for (const f of B["daylight-depth"].focus) assert.ok(f.room);
  const dark = new Set(B["daylight-depth"].items.map((x) => `${x.apartment}:${x.room?.key}`));
  assert.ok([...dark].every((k) => B["daylight-depth"].focus.some((f) => `${f.apartment}:${f.room?.key}` === k)));
});

test("rounded geometry: a ring's corners rounded by at most half a side, collinear points dropped; a line's inner corners rounded", () => {
  const sq: XY[] = [[0, 0], [2, 0], [4, 0], [4, 4], [0, 4]];
  assert.deepEqual(cornersOf(sq), [[0, 0], [4, 0], [4, 4], [0, 4]]);
  assert.equal(roundedRing(sq, 1), "M 0 1 Q 0 0 1 0 L 3 0 Q 4 0 4 1 L 4 3 Q 4 4 3 4 L 1 4 Q 0 4 0 3 Z");
  assert.equal(roundedRing([[0, 0], [1, 0], [1, 1], [0, 1]], 5), "M 0 0.5 Q 0 0 0.5 0 L 0.5 0 Q 1 0 1 0.5 L 1 0.5 Q 1 1 0.5 1 L 0.5 1 Q 0 1 0 0.5 Z", "half a side at most");
  assert.equal(roundedLine([[0, 0], [4, 0], [4, 3]], 1), "M 0 0 L 3 0 Q 4 0 4 1 L 4 3");
  assert.equal(roundedLine([[0, 0], [1, 1]], 1), "M 0 0 L 1 1");
  assert.equal(roundedLine([[0, 0]], 1), "");
});

test("F1-04 of the architect's project: the access graph, the shared walls and doors, the ways, the corner dots, as the canvas draws them", () => {
  const PL: Record<string, AptPlace> = {};
  const all = Object.values(F104.overlay).flatMap((a) => a.items).flatMap(pointsOf);
  const xs = all.map((q) => q[0]);
  const ys = all.map((q) => q[1]);
  PL["F1-04"] = { dy: 0, rings: [[[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]]], box: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }, top: [0, 0], centre: [0, 0] };
  const priv = drawingOf(overlayOf(F104.overlay["door-depth"]), PL, 1);
  const lines = priv.items.filter((x) => x.draw === "line");
  assert.equal(lines.length, 6, "the entrance, four doors of the hall, the open kitchen's side");
  assert.deepEqual(lines.filter((x) => x.draw === "line" && x.dash).length, 1);
  assert.deepEqual(priv.items.filter((x) => x.draw === "node" && x.big).map((x) => x.room?.name), ["Bedroom", "Children"]);
  assert.deepEqual(priv.labels.map((l) => l.text).sort(), ["1", "2", "2", "2", "2", "2"]);
  assert.equal(priv.items.filter((x) => x.draw === "entrance").length, 1);
  const bes = drawingOf(overlayOf(F104.overlay["sleeping-beside-day-zone"]), PL, 1).items;
  assert.equal(bes.filter((x) => x.draw === "line").length, 4, "the 4 edges of the mockup: Bedroom to Children, Bath and Hall, Children to Hall");
  assert.deepEqual(F104.overlay["sleeping-beside-day-zone"].focus.map((f) => f.room?.name).sort(), ["Bedroom", "Children", "Living room", "Open kitchen"]);
  const ways = drawingOf(overlayOf(F104.overlay["zoning-paths"]), PL, 1).items.filter((x) => x.draw === "line");
  assert.equal(ways.length, 2);
  for (const w of ways) if (w.draw === "line") assert.ok(w.arrow && w.points.length === 4 && roundedLine(w.points as XY[], 0.3).split("Q").length === 3, "entrance, hall, door, room: two rounded corners");
  const dots = drawingOf(overlayOf(F104.overlay["room-corners"]), PL, 1).items.filter((x) => x.draw === "dots");
  assert.deepEqual(dots.map((x) => (x.draw === "dots" ? [x.room?.name, x.points.length] : null)), [["Corridor", 6], ["Living room", 6]]);
  const area = drawingOf(overlayOf(F104.overlay["daylight-depth"]), PL, 1);
  assert.equal(area.items.filter((x) => x.draw === "area").length, 3);
  for (const it of area.items) if (it.draw === "area") assert.ok(roundedRing(it.rings[0] as XY[], 0.2).startsWith("M ") && roundedRing(it.rings[0] as XY[], 0.2).endsWith(" Z"));
});

test("the bars light their units: hover lights them while the pointer is on the bar, a click holds them, a second click, Esc or the cross lets them go", () => {
  resetOverlayLine();
  const A = [{ apartment: "F1-04", room: "f" }];
  const Bu = [{ apartment: "F1-05", room: "b" }, { apartment: "F1-06", room: "c" }];
  hoverBar({ line: "apartment-furniture-score", bar: 5 }, A);
  assert.deepEqual(overlayLineNow().lit, A);
  hoverBar(null);
  assert.equal(overlayLineNow().lit, null, "leaving the bar: nothing lit");
  assert.equal(holdBar({ line: "walk-through-rooms", bar: 0 }, Bu), true);
  assert.deepEqual(overlayLineNow().lit, Bu);
  hoverBar({ line: "apartment-furniture-score", bar: 5 }, A);
  assert.deepEqual(overlayLineNow().lit, A, "another bar hovered lights its own");
  hoverBar(null);
  assert.deepEqual(overlayLineNow().lit, Bu, "and the held bar's come back");
  refreshHeld([{ apartment: "F1-05", room: "b" }]);
  assert.deepEqual(overlayLineNow().lit, [{ apartment: "F1-05", room: "b" }], "the held bar's units follow the answer read again");
  assert.equal(holdBar({ line: "walk-through-rooms", bar: 0 }, Bu), false, "a second click lets it go");
  assert.deepEqual([overlayLineNow().held, overlayLineNow().lit], [null, null]);
  holdBar({ line: "walk-through-rooms", bar: 0 }, Bu);
  holdBar({ line: "check", bar: 0 }, A);
  assert.deepEqual([overlayLineNow().held, overlayLineNow().lit], [{ line: "check", bar: 0 }, A], "a click on another bar holds that one");
  releaseBar();
  assert.deepEqual([overlayLineNow().held, overlayLineNow().lit], [null, null], "Esc");
  holdBar({ line: "check", bar: 0 }, A);
  closeOverlay();
  assert.deepEqual([overlayLineNow().held, overlayLineNow().lit], [null, null], "the legend chip's cross");
  refreshHeld(null);
  resetOverlayLine();
});
