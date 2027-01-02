// The row at the foot of the canvas (the project lead, 2027-01-02; ui APP_RULES.md 16, 17 foot="strip"): where it and the
// chat bar over it stand, and north in it, on the plan and in the 3D view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { gridToScene, northDeg, viewNorthDeg } from "../src/site/plan";
import { Foot3d, tellNorth } from "../src/site/Foot3d";
import { FOOT_PX, LEGEND_RESERVE_PX, TALK_GAP_PX, talkBottom, talkTop } from "../src/ui/canvasHost";
import { TALK_BAR_PX, TALK_BOTTOM_PX } from "../src/studio/talkBar";

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
const ROW_PX = 30, STRIP_PX = 12 + FOOT_PX;      // ui's pills, and where its strip stands over the lower edge

/** A camera at a place looking at the origin, with `up` (the scene's y, or the plan's up while it looks straight down). */
const looking = (x: number, y: number, z: number, up = new THREE.Vector3(0, 1, 0)) => {
  const c = new THREE.PerspectiveCamera();
  c.up.copy(up);
  c.position.set(x, y, z);
  c.lookAt(0, 0, 0);
  return c.quaternion;
};
const near = (a: number, b: number) => assert.ok(Math.abs(((a - b + 540) % 360) - 180) < 1e-6, `${a} != ${b}`);

test("north in the 3D view: clockwise from the screen's up, from the camera's own heading, at every tilt", () => {
  for (const y of [5, 60, 500]) {
    near(viewNorthDeg(looking(0, y, 100)), 0);      // looks north (-z)
    near(viewNorthDeg(looking(-100, y, 0)), 270);      // looks east: north lies to the left
    near(viewNorthDeg(looking(0, y, -100)), 180);
    near(viewNorthDeg(looking(100, y, 0)), 90);      // looks west: north lies to the right
  }
});

test("the view turned onto the plan gives the plan's own north (the known 18.2 degrees of Damerowstraße 58B to 58G)", () => {
  for (const north of [0, 18.2076, 48.158, 199, 317.6794]) {
    const bearing = (((90 - north) % 360) + 360) % 360;
    assert.ok(Math.abs(northDeg(bearing) - north) < 1e-6);
    const up = gridToScene(0, 1, { x: 0, z: 0 }, bearing);      // the plan's up in the scene
    near(viewNorthDeg(looking(0, 100, 0, new THREE.Vector3(up.x, 0, up.z))), north);
  }
});

test("the 3D view's foot: ui's row with north alone, by the whole degree; no scale, no zoom, no legend", () => {
  const html = () => renderToStaticMarkup(createElement(Foot3d));
  assert.doesNotMatch(html(), /st-north/, "no mark before the first picture");
  tellNorth(301.4);
  assert.match(html(), new RegExp(`^<div class="ss-foot st-zc" style="--st-foot:${FOOT_PX}px">`));
  assert.match(html(), /class="st-zc-zoom st-foot-tools"><span class="st-zoomrow"><span class="st-north".*rotate\(301\)/);
  assert.doesNotMatch(html(), /st-scale|st-zoom-fit/);
  tellNorth(359.7);
  assert.match(html(), /rotate\(0\)/, "a full turn is 0, not 360");
  const scene = src("site/SiteScene.tsx");
  assert.match(scene, /<Scene [^\n]*\/>\s*<NorthWatch \/>/, "read after the scene moved its camera");
  assert.match(scene, /<Foot3d \/>/);
});

test("the chat bar stands over the row, and where the row is higher it goes up with it; a legend of two lines leaves it", () => {
  const one = STRIP_PX + ROW_PX;
  assert.equal(one, 52);
  assert.equal(talkBottom(one), TALK_BOTTOM_PX);
  assert.equal(talkBottom(STRIP_PX + 46), TALK_BOTTOM_PX, "two lines: the bar stays where it stands");
  assert.equal(talkBottom(127), 127 + TALK_GAP_PX, "a legend risen over the tools on a narrow canvas");
  for (const foot of [0, one, 68, 74, 127]) assert.ok(talkBottom(foot) > foot && talkTop(foot) === talkBottom(foot) + TALK_BAR_PX);
  assert.ok(talkTop(STRIP_PX + LEGEND_RESERVE_PX) >= talkTop(one), "Fit keeps the bar's room with the tallest legend");
  const css = src("styles/canvas3.css");
  assert.ok(css.includes(`--sn-talk-bottom: max(${TALK_BOTTOM_PX}px, calc(var(--sn-foot-h, 0px) + ${TALK_GAP_PX}px));`), "the stylesheet's rule is this one");
});

test("north is drawn in the row only: the arrow on the plan, its words and its places are gone", () => {
  for (const f of ["site/RoofGuide.tsx", "styles/site.css", "styles/studio.css", "styles/canvas3.css"]) assert.doesNotMatch(src(f), /ss-north|northAria/, f);
  assert.doesNotMatch(src("texts/site.ts"), /northAria/);
  assert.match(src("styles/studio.css"), /\n\.sn-fr-legend \{ display: flex;/, "the frame's legend has no place of its own");
});
