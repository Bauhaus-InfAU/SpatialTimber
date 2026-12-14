// The design sheet's pictures (H099; 2026-10-20: "the final result was cropped and flipped, not properly
// oriented ... would it be able to have something what can be clicked on and displayed fully"): a result's plan is drawn
// from its drawing placed in the building (the same drawing the canvas draws: here `editDrawing`, equal to the server's
// `designs.drawing` by tests/editDraw.test.ts) for a plain, a mirrored (sx -1) and a turned (sx -1, sy -1) apartment, the
// whole plan in its box with its aspect kept (the leaf of an entrance that opens out and the entrance's arrow included);
// the tools' PNG only where no drawing could be made. Every picture of the sheet is a button that opens it large; the
// overlay's rules (open, close, step within the block, the keys) and its markup.
import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { ringsPath } from "../src/design/model";
import type { Placed, XY } from "../src/design/model";
import { drawnDoors } from "../src/studio/canvasDraw";
import type { JobSheet as Sheet } from "../src/studio/contract";
import { editDrawing } from "../src/studio/editDraw";
import type { Frame } from "../src/studio/editor/cells";
import { bigFrame, fitSize, pictureName, placeIn, stepIn, ZOOM_SPACE, zoomKey, zoomReduce } from "../src/studio/zoom";
import type { ZoomAt } from "../src/studio/zoom";
import { entranceArrow } from "../src/ui/editor/entranceArrow";
import { PictureZoom, Zoomable, ZoomView } from "../src/ui/PictureZoom";
import { boxOf, fitBox, FRAME, PLAN_MARGIN_PX, PLAN_PAD, planExtent, ResultPic, resultItem, ResultThumb } from "../src/ui/SheetPictures";
import type { Box } from "../src/ui/SheetPictures";
import { mk } from "./editor/helpers";

// the sheet's attempts and inputs import their styles (sheet.css), which the node tests cannot load: an empty module in
// their place for this file's dynamic imports below
register("data:text/javascript," + encodeURIComponent('export async function load(url, ctx, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx); }'));
const { AttemptsBlock } = await import("../src/ui/SheetAttempts");
const { InputsPictures } = await import("../src/ui/SheetTask");
const { attemptGroups } = await import("../src/studio/sheet");

// React 19 puts a preload link before an image rendered on its own: not part of the picture
const html = (el: ReactElement) => renderToString(el).replace(/<!-- -->/g, "").replace(/^<link rel="preload" as="image" href="[^"]*"\/>/, "");
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const inside = (b: Box, p: XY, eps = 1e-9) => p[0] >= b[0] - eps && p[0] <= b[0] + b[2] + eps && p[1] >= b[1] - eps && p[1] <= b[1] + b[3] + eps;
const viewBox = (s: string): Box => {
  const m = /viewBox="([^"]+)"/.exec(s);
  assert.ok(m, `no viewBox in ${s.slice(0, 200)}`);
  return m[1].split(" ").map(Number) as Box;
};

// a plan of 8 by 4 cells: the living room above, the bedroom below, a door between them, the entrance of two cells on
// the lower side opening out (the architect's door detail, AP30), so its leaf swings outside the rooms
const PLAN = mk(["llllllll", "llllllll", "bbbbbbbb", "bbbbbbbb"], [
  { room: "l", from: "b", at: [5.5, 2] },
  { room: "b", from: "entrance", at: [1.5, 0], opens: "from" } as never,
  { room: "b", from: "entrance", at: [2.5, 0], opens: "from" } as never,
]);
const FRAMES: Record<string, Frame> = { plain: { sx: 1, sy: 1, ox: 3, oy: 5 }, mirrored: { sx: -1, sy: 1, ox: 3, oy: 5 }, turned: { sx: -1, sy: -1, ox: 3, oy: 5 } };
const drawn = (fr: Frame): Placed => editDrawing({ grid_m: 0.625, canonical_frame: fr }, PLAN)!;
const PNG = "/api/studio/job_picture?folder=x&job=J15&path=plans%2FF2-03%2FA.png";

test("a result is drawn from its drawing in the building, as the canvas places it, for a plain, a mirrored and a turned apartment; not from the PNG", () => {
  const out: Record<string, { d: Placed; s: string; vb: Box }> = {};
  for (const [k, fr] of Object.entries(FRAMES)) {
    const d = drawn(fr);
    const s = html(createElement(ResultPic, { p: { proposal: `J15/F2-03/${k}`, drawing: d, picture: PNG }, frame: FRAME.result }));
    assert.ok(s.startsWith('<svg class="sn-thumb"'), `${k}: drawn as a drawing: ${s.slice(0, 80)}`);
    assert.ok(!s.includes("<img"), `${k}: the PNG is not shown where the drawing is`);
    assert.ok(s.includes('preserveAspectRatio="xMidYMid meet"'), `${k}: the aspect is kept`);
    // the rooms are drawn at their world coordinates as they are: no turn or mirror on the page
    const rooms = [...s.matchAll(/<path d="([^"]+)" fill="[^"]+" class="dz-room"/g)].map((m) => m[1]);
    assert.deepEqual(rooms, d.rooms.map((r) => ringsPath(r.rings)), `${k}: the rooms as placed`);
    out[k] = { d, s, vb: viewBox(s) };
  }
  const { plain, mirrored, turned } = out;
  // the drawings themselves: mirrored across x = 0, turned half way round (both axes)
  const pts = (d: Placed) => d.rooms.flatMap((r) => r.rings.flat());
  pts(plain.d).forEach((p, i) => {
    assert.ok(near(pts(mirrored.d)[i][0], -p[0], 1e-6) && near(pts(mirrored.d)[i][1], p[1], 1e-6), "mirrored: x turned over");
    assert.ok(near(pts(turned.d)[i][0], -p[0], 1e-6) && near(pts(turned.d)[i][1], -p[1], 1e-6), "turned: x and y turned over");
  });
  // and their pictures with them: the same box mirrored, the same size
  const [x, y, w, h] = plain.vb;
  assert.ok(near(mirrored.vb[0], -(x + w), 1e-6) && near(mirrored.vb[1], y, 1e-6) && near(mirrored.vb[2], w, 1e-6) && near(mirrored.vb[3], h, 1e-6), `mirrored box ${mirrored.vb} of ${plain.vb}`);
  assert.ok(near(turned.vb[0], -(x + w), 1e-6) && near(turned.vb[1], -(y + h), 1e-6) && near(turned.vb[2], w, 1e-6) && near(turned.vb[3], h, 1e-6), `turned box ${turned.vb} of ${plain.vb}`);
  // The architect's door detail reached the picture: the entrance's leaf swings out of the rooms
  const room = boxOf(pts(mirrored.d).map((p) => [p]), 0)!;
  const ent = drawnDoors(mirrored.d).find((x) => x.entrance)!;
  assert.ok(!inside(room, ent.leaf), "the entrance opens out");
});

test("the whole plan fits its box, its aspect kept: rooms, every door's leaf and swing at its drawn width, the entrance's arrow", () => {
  for (const [k, fr] of Object.entries(FRAMES)) {
    const d = drawn(fr);
    const doors = drawnDoors(d);
    for (const [W, H] of [FRAME.result, FRAME.attempt, [60, 160], [900, 500]] as [number, number][]) {
      const { vb, k: scale } = fitBox(planExtent(d, doors)!, W, H, PLAN_PAD, PLAN_MARGIN_PX);
      // meet: the box fills the frame in its tighter direction, at exactly `scale` world units per pixel
      assert.ok(near(Math.max(vb[2] / W, vb[3] / H), scale, 1e-12), `${k} ${W}x${H}: the scale`);
      assert.ok(vb[2] / W <= scale + 1e-12 && vb[3] / H <= scale + 1e-12, `${k} ${W}x${H}: fits both ways`);
      const u = (px: number) => px * scale;
      for (const r of d.rooms) for (const ring of r.rings) for (const p of ring) assert.ok(inside(vb, p), `${k} ${W}x${H}: room point ${p} in ${vb}`);
      for (const x of doors) {
        for (const p of [x.a, x.b, x.leaf, [x.leaf[0] + x.b[0] - x.a[0], x.leaf[1] + x.b[1] - x.a[1]] as XY]) assert.ok(inside(vb, p), `${k} ${W}x${H}: door point ${p} in ${vb}`);
        if (x.entrance) for (const p of entranceArrow(x, u).points) assert.ok(inside(vb, p), `${k} ${W}x${H}: arrow point ${p} in ${vb}`);
      }
      // the box of H085 (the rooms and 0.4 m) cut the leaf of an entrance that opens out
      const ent = doors.find((x) => x.entrance)!;
      assert.ok(!inside(boxOf(d.rooms.flatMap((r) => r.rings), 0.4)!, ent.leaf), `${k}: the old box would crop the leaf`);
    }
  }
});

test("no drawing: the tools' PNG whole in its box; neither: no picture; shown large, the PNG scaled to fit", () => {
  const png = html(createElement(ResultPic, { p: { proposal: "J1/F1-02/A", drawing: { placed: false, why: "no frame" }, picture: PNG }, frame: FRAME.result }));
  assert.ok(png.startsWith('<img class="sn-png"') && png.includes(`src="${PNG.replace(/&/g, "&amp;")}"`), png);
  assert.equal(html(createElement(ResultPic, { p: { proposal: "J1/F1-02/A", drawing: null, picture: null }, frame: FRAME.result })), '<span class="ds-none">no picture</span>');
  const big = html(createElement(ResultPic, { p: { proposal: "J1/F1-02/A", drawing: null, picture: PNG }, frame: [800, 600], big: true }));
  assert.ok(big.startsWith('<img class="pz-img"') && big.includes("max-width:800px") && big.includes("max-height:600px"), big);
  assert.deepEqual(fitSize(400, 300, 1208, 652), [869, 652]);
  assert.deepEqual(fitSize(300, 900, 1208, 652), [217, 652]);
  assert.deepEqual(fitSize(0, 0, 10, 20), [10, 20]);
  // shown large, a drawing is sized to its room in pixels, with the rooms' names and the furniture's detail
  const d = drawn(FRAMES.mirrored);
  const s = html(createElement(ResultPic, { p: { proposal: "J15/F2-03/A", drawing: d, picture: PNG }, frame: [1000, 600], big: true }));
  const vb = viewBox(s);
  const w = Number(/width:(\d+)px/.exec(s)?.[1]);
  const h = Number(/height:(\d+)px/.exec(s)?.[1]);
  assert.ok(w <= 1000 && h <= 600 && (w === 1000 || h === 600), `the largest size that fits: ${w} x ${h}`);
  assert.ok(Math.abs(w / h - vb[2] / vb[3]) < 0.01, "its aspect kept");
  assert.ok(s.includes('class="dz-label"') && s.includes("dz-plan d2"), "names and the closest detail");
});

test("the overlay's rules: it opens on a picture, closes (Esc), and the arrows step within the block and stop at its ends", () => {
  const ids = ["a1", "a2", "a3"];
  let at: ZoomAt = zoomReduce(null, { type: "open", block: "attempts", id: "a2" });
  assert.deepEqual(at, { block: "attempts", id: "a2" });
  at = zoomReduce(at, { type: "step", dir: 1, ids });
  assert.deepEqual(at, { block: "attempts", id: "a3" });
  assert.deepEqual(zoomReduce(at, { type: "step", dir: 1, ids }), at, "no step past the last");
  at = zoomReduce(zoomReduce(at, { type: "step", dir: -1, ids }), { type: "step", dir: -1, ids });
  assert.deepEqual(at, { block: "attempts", id: "a1" });
  assert.deepEqual(zoomReduce(at, { type: "step", dir: -1, ids }), at, "no step before the first");
  assert.equal(zoomReduce(at, { type: "close" }), null);
  assert.equal(zoomReduce(null, { type: "step", dir: 1, ids }), null, "a step while closed opens nothing");
  assert.deepEqual(zoomReduce({ block: "attempts", id: "gone" }, { type: "step", dir: 1, ids }), { block: "attempts", id: "gone" });
  assert.deepEqual(["Escape", "Esc", "ArrowLeft", "ArrowRight", "ArrowUp", "a", "Enter"].map(zoomKey), ["close", "close", "prev", "next", null, null, null]);
  assert.equal(stepIn(ids, "a1", -1), null);
  assert.equal(stepIn(ids, "a1", 1), "a2");
  assert.equal(stepIn(ids, "x", 1), null);
  assert.deepEqual(placeIn(ids, "a1"), { n: 1, of: 3, prev: false, next: true });
  assert.deepEqual(placeIn(ids, "a3"), { n: 3, of: 3, prev: true, next: false });
  // the room for the picture: the window less the margins, the padding and the caption
  assert.deepEqual(bigFrame(1280, 800), [1280 - 2 * ZOOM_SPACE.margin - 2 * ZOOM_SPACE.padding, 800 - 2 * ZOOM_SPACE.margin - 2 * ZOOM_SPACE.padding - ZOOM_SPACE.caption]);
  assert.deepEqual(bigFrame(100, 100), [80, 80]);
  assert.equal(pictureName(PNG), "A.png");
  assert.equal(pictureName("/api/studio/job_picture?folder=x&job=J3&path=charts/area.png"), "area.png");
  assert.equal(pictureName("plain.png"), "plain.png");
});

test("the overlay: the picture drawn for its room, the caption and its lines, its place in the block, the steps and Close", () => {
  const d = drawn(FRAMES.turned);
  const item = { caption: "F2-03, attempt 2: hall first", lines: ["+ quiet bedrooms", null, "– too long"], render: (f: [number, number]) => createElement(ResultPic, { p: { proposal: "J15/F2-03/A", drawing: d }, frame: f, big: true }) };
  const s = html(createElement(ZoomView, { item, place: { n: 2, of: 3, prev: true, next: true }, frame: [1000, 600], onClose: () => {}, onStep: () => {} }));
  assert.ok(s.includes('role="dialog"') && s.includes('aria-modal="true"') && s.includes('aria-label="F2-03, attempt 2: hall first"'), s.slice(0, 200));
  assert.ok(s.includes('<span class="pz-caption">F2-03, attempt 2: hall first</span>'));
  assert.deepEqual([...s.matchAll(/<span class="pz-line">([^<]+)<\/span>/g)].map((m) => m[1]), ["+ quiet bedrooms", "– too long"], "the empty line left out");
  assert.ok(s.includes(">2 of 3<") && s.includes('aria-label="the previous picture"') && s.includes('aria-label="the next picture"') && s.includes('aria-label="Close the picture"'));
  assert.ok(!/disabled=""[^>]*aria-label="the (previous|next) picture"/.test(s), "both steps possible in the middle");
  assert.ok(s.includes('<svg class="sn-thumb"') && /width:(\d+)px/.test(s), "the drawing at its size");
  const first = html(createElement(ZoomView, { item, place: { n: 1, of: 3, prev: false, next: true }, frame: [1000, 600], onClose: () => {}, onStep: () => {} }));
  assert.ok(/disabled=""[^>]*aria-label="the previous picture"/.test(first) && !/disabled=""[^>]*aria-label="the next picture"/.test(first), "the first: no step back");
  const one = html(createElement(ZoomView, { item, place: { n: 1, of: 1, prev: false, next: false }, frame: [1000, 600], onClose: () => {}, onStep: () => {} }));
  assert.ok(!one.includes("of 1") && !one.includes("the next picture") && one.includes("Close the picture"), "a block of one picture: Close only");
});

test("a picture is a button that opens it in its block inside the sheet's body; outside it a plain frame; the overlay is closed at first", () => {
  const item = { caption: "x", render: () => null };
  const s = html(createElement(PictureZoom, null, createElement(Zoomable, { block: "result", item, className: "sn-plan-pic", children: "pic" })));
  assert.ok(s.startsWith('<div class="pz-root"><button type="button" class="pz-thumb sn-plan-pic" data-zoom-block="result" data-zoom-id="'), s);
  assert.ok(s.includes('aria-haspopup="dialog"') && s.includes('title="Show large: x"') && !s.includes('role="dialog"'), s);
  assert.equal(html(createElement(Zoomable, { block: "result", item, className: "sn-plan-pic", children: "pic" })), '<div class="sn-plan-pic">pic</div>');
});

test("the design sheet's blocks: every input, attempt with a drawing and result opens large in its block; the result drawn in the building, the PNG only without a drawing", () => {
  const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "sheet_design.json"), "utf8")) as Sheet;
  const dm = drawn(FRAMES.mirrored);
  const out = { placed: true, rings: dm.rooms.flatMap((r) => r.rings), edges: [], entrance_wall: [], entrance: [], fixed: { shafts: [], walls: [], supports: [] }, grid_m: 0.625, area_m2: 12.5, type: "1r" };
  const sheet = {
    ...fx,
    result: {
      ...fx.result,
      plans: fx.result.plans!.map((p) => (p.apartment === "F2-03" ? { ...p, drawing: dm } : { ...p, drawing: null })),
      attempts: { "F2-03": [{ n: 1, tried: "hall first", worked: "quiet", did_not_work: null, drawing: dm, problem: null }, { n: 2, tried: "short", drawing: null, problem: "the grid is not the outline's size" }, { n: 3, tried: "again", drawing: dm, problem: null }] },
    },
    inputs: { ...fx.inputs, pictures: { "F2-03": { outline: out, from: [{ name: "J2/F2-03/A", role: "adapt", concept: null, drawing: dm }] }, "F2-04": { outline: out, from: [] } } },
  } as unknown as Sheet;
  const plans = sheet.result.plans!;
  const s = html(createElement(PictureZoom, null,
    createElement(InputsPictures, { sh: sheet }),
    createElement(AttemptsBlock, { groups: attemptGroups(sheet) }),
    ...plans.map((p) => createElement(ResultThumb, { key: p.proposal, p }))));
  const blocks = [...s.matchAll(/data-zoom-block="([a-z]+)"/g)].map((m) => m[1]);
  assert.equal(blocks.join(" "), "inputs inputs inputs attempts attempts result result", "each picture in its block, in the order the sheet shows them; the malformed attempt has none");
  // the result of F2-03 is drawn from its drawing as placed (mirrored), F2-04 has only the tools' PNG
  const res = s.slice(s.indexOf('data-zoom-block="result"'));
  assert.ok(res.indexOf(ringsPath(dm.rooms[0].rings)) > 0, "F2-03's result drawn from its drawing");
  assert.ok(res.includes('<img class="sn-png" src="/api/studio/job_picture?folder=x&amp;job=J7&amp;path=plans/F2-04/A.png"'), "F2-04: the PNG without a drawing");
  assert.ok(res.includes('<span class="sn-plan-k">A</span>'), "the plan's letter on its picture");
  // shown large: F2-03 in the building, F2-04 the tools' picture with the line that says so
  const big = resultItem(plans.find((p) => p.apartment === "F2-03")!);
  assert.equal(big.caption, "F2-03, design J7/F2-03/A");
  assert.ok(!(big.lines ?? []).some((l) => l && l.startsWith("The tools' picture")));
  const fb = resultItem(plans.find((p) => p.apartment === "F2-04")!);
  assert.ok((fb.lines ?? []).some((l) => l && l.startsWith("The tools' picture: drawn in the plan's own grid frame")));
  const bigSvg = html(createElement(() => big.render([1000, 600]) as ReactElement));
  assert.ok(bigSvg.startsWith('<svg class="sn-thumb"') && bigSvg.includes('class="dz-label"'), "large: drawn again with the rooms' names");
});
