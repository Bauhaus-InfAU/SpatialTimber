import { test } from "node:test";
import assert from "node:assert/strict";
import { FAVICON_PATHS, FAVICON_PORTS, FAVICON_COLOURS, FAVICON_TILE, faviconSvg, faviconDataUrl } from "../favicons.mjs";
import { APPS } from "../src/project";

test("every app and the launcher has an icon, found by its port", () => {
  for (const [k, a] of Object.entries(APPS)) assert.equal(FAVICON_PORTS[a.port], k);
  assert.equal(FAVICON_PORTS[8760], "home");
  assert.equal(new Set(Object.values(FAVICON_PATHS)).size, 7);
  assert.equal(new Set(Object.values(FAVICON_COLOURS)).size, 7);
});

test("the icon is the dark tile with the line in the app's colour, on the 16 px grid", () => {
  for (const a of Object.keys(FAVICON_PATHS) as (keyof typeof FAVICON_PATHS)[]) {
    const s = faviconSvg(a);
    assert.match(s, new RegExp(FAVICON_TILE));
    assert.match(s, new RegExp(`stroke="${FAVICON_COLOURS[a]}"`));
    for (const n of FAVICON_PATHS[a].match(/-?\d+(\.\d+)?/g)!.map(Number)) assert.ok(n >= 0 && n <= 16, `${a}: ${n}`);
    assert.ok(faviconDataUrl(a).startsWith("data:image/svg+xml,"));
  }
});
