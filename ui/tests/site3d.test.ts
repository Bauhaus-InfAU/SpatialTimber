// The site's and the extension's 3D values (ui/src/site3d.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTENSION_3D, SITE_3D, fade3D, roomLine3D } from "../src/site3d";
import { MEASURE_RAMP, ROOM_COLOUR_LIGHT } from "../src/plan";

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// the spread of r, g and b (0..255): under about 16 a colour is a grey and its hue is rounding noise
const chroma = (h: string) => { const c = rgb(h); return Math.max(...c) - Math.min(...c); };
const hue = (h: string) => { const [r, g, b] = rgb(h).map((v) => v / 255), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); return d === 0 ? 0 : (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; };

test("a room line is its face's own hue, darker", () => {
  for (const face of Object.values(ROOM_COLOUR_LIGHT)) {
    const line = roomLine3D(face);
    assert.match(line, /^#[0-9A-F]{6}$/);
    assert.ok(lum(line) < lum(face) - 20, `${line} darker than ${face}`);
    if (hue(face) !== 0) assert.ok(Math.abs(hue(line) - hue(face)) < 4, `${line} keeps the hue of ${face}`);
  }
});

test("Cardboard: rooms light card, the core white, the base clay while edited and light once built", () => {
  for (const t of [EXTENSION_3D.dark, EXTENSION_3D.light]) {
    assert.equal(t.room.living, ROOM_COLOUR_LIGHT.living);
    assert.equal(t.room.core, "#FFFFFF");
    assert.equal(t.core.tread, "#FFFFFF");
    assert.equal(t.core.floor, "#FFFFFF");
    assert.ok(t.apartmentLine.widthPx >= 3 && t.apartmentLine.dashM > 0 && t.apartmentLine.gapM > 0);
    assert.ok(Math.abs(lum(t.roomLine.living) - lum(t.apartmentLine.colour)) > 60, "the room line apart from the apartment line");
    assert.ok(t.fade.faceOpacity <= 0.2 && t.missing.fillOpacity === 0);
    assert.ok(lum(t.base.built.wall) > lum(t.base.editing.wall) + 40, "built: lighter than the clay");
  }
  assert.equal(EXTENSION_3D.dark.base.editing.roof, SITE_3D.dark.pick.roof);
  assert.ok(lum(EXTENSION_3D.dark.base.built.roof) > 235, "dark theme: almost white");
});

test("fade3D mixes toward the fade colour", () => {
  assert.equal(fade3D("#000000", { toward: "#FFFFFF", mix: 0.5 }), "#808080");
  assert.equal(fade3D("#D97757", { toward: "#FFFFFF", mix: 0 }), "#D97757");
});

test("utilColour3D starts at sand, not oat, and ends at clay", async () => {
  const { utilColour3D } = await import("../src/site3d");
  const { MEASURE_RAMP } = await import("../src/plan");
  assert.equal(utilColour3D(0), MEASURE_RAMP[3].toUpperCase());
  assert.equal(utilColour3D(0.95), MEASURE_RAMP[9].toUpperCase());
  assert.ok(lum(utilColour3D(0)) < lum(EXTENSION_3D.light.base.built.roof) - 10, "a low value darker than the light base");
});

test("the tuning after the first render: the shaft see-through, faded lines quiet, below apart from the base", () => {
  for (const t of [EXTENSION_3D.dark, EXTENSION_3D.light]) {
    assert.ok(t.core.shaftOpacity < 0.5);
    assert.ok(t.fade.lineOpacity <= 0.06 && t.fade.roomLines === false);
    assert.ok(Math.abs(lum(t.below.face) - lum(t.base.built.wall)) > 20, "below reads apart from the base");
  }
});

test("closer to the old demonstrator: a white dash with empty gaps, ghosts, the warm hover glow, level 3 detail", () => {
  for (const t of [EXTENSION_3D.dark, EXTENSION_3D.light]) {
    assert.equal(t.apartmentLine.colour, "#FFFFFF");
    assert.equal(t.apartmentLine.gapColour, null);
    assert.ok(t.ghost.faceOpacity >= 0.08 && t.ghost.faceOpacity <= 0.12 && t.ghost.edgeOpacity >= 0.3);
    assert.equal(t.hover.intensity, 0, "no glow");
    assert.ok(t.analysis.dimOpacity === 0.12 && t.analysis.roomsUnderWalls === 0.08);
    assert.ok(lum(t.detail.cutTop) > 90 && lum(t.detail.cutTop) < 160 && lum(t.detail.wall.inner) > 230, "cut tops a mid grey, not ink");
    assert.ok(t.apartmentLine.halo.opacity > 0 && t.apartmentLine.halo.widthPx > t.apartmentLine.widthPx);
    assert.ok(t.analysis.facadeOpacity < 0.5);
  }
  assert.ok(lum(EXTENSION_3D.dark.ghost.edge) > 200, "dark: the ghosts' edges light");
});

test("hover3D: a lighter hue of the face's own colour, never white", async () => {
  const { hover3D } = await import("../src/site3d");
  for (const face of ["#788C5D", "#6A9BCC", "#D97757", ...Object.values(ROOM_COLOUR_LIGHT)]) {
    const h = hover3D(face, EXTENSION_3D.dark.hover);
    assert.ok(lum(h) > lum(face), `${h} lighter than ${face}`);
    assert.notEqual(h, "#FFFFFF");
    if (chroma(face) > 16) assert.ok(Math.abs(hue(h) - hue(face)) < 4, `${h} keeps the hue of ${face}`);
  }
  assert.equal(hover3D("#808080", { lighten: 0 }), "#808080");
});

test("unfurnished: a still hatch a tone darker than the face under it, at the plan's 45 degrees", async () => {
  const { unfurnished3D } = await import("../src/site3d");
  for (const th of [EXTENSION_3D.dark, EXTENSION_3D.light]) {
    const u = th.unfurnished;
    assert.equal(u.angleDeg, 45);
    assert.ok(u.spacingM > u.widthM * 4 && u.opacity > 0 && u.opacity < 1);
    for (const face of ["#788C5D", "#6A9BCC", "#EBC9B7", "#CF9F52", MEASURE_RAMP[0]]) {
      const h = unfurnished3D(face, u);
      assert.ok(lum(h) < lum(face) - 15, `${h} darker than ${face}`);
      if (hue(face) !== 0) assert.ok(Math.abs(hue(h) - hue(face)) < 4, `${h} keeps the hue of ${face}`);
    }
  }
});

test("look A at level 3 and context K3: the drawings' values, open choices left open", () => {
  for (const th of [EXTENSION_3D.dark, EXTENSION_3D.light]) {
    const l = th.level3;
    assert.equal(l.cut.outline.colour, "#2B2A26");
    assert.equal(l.cut.outline.px, 2);
    assert.equal(l.cut.heightM, 1.5, "cut at 1.5 m");
    assert.ok(l.furniture.block.detail.px === 0.5 && l.furniture.block.detail.opacity === 0.45);
    assert.equal(l.furniture.style, "modelled");
    assert.ok(l.side.shadeMax > 0 && l.side.shadeMax < 0.15);
    assert.equal(l.door.entrance.colour, "#9E4A30");
    assert.ok(th.context.apartment.faceOpacity === 0.08 && th.context.core.outline.colour === "#D97757");
  }
  assert.equal(EXTENSION_3D.dark.context.apartment.outline.colour, "#ECE9E1");
  assert.equal(EXTENSION_3D.light.context.apartment.outline.colour, "#2B2A26");
  assert.ok(lum(EXTENSION_3D.dark.context.below.side) < 50 && lum(EXTENSION_3D.light.context.below.side) > 200, "below recedes into each ground");
});
