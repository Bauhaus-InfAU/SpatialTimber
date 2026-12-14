// The browser's keys under the studio's name (rebuild R7): a key this browser does not hold yet takes the value of its
// name before R7 over, so the architect's theme, panels, 3D look and last project survive the rename.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { LAST_PROJECT_KEY, LOOK3D_KEY, oldKeyOf, panelKey, readKey, THEME_KEY } from "../src/studio/storage";
import { readTheme } from "../src/studio/theme";
import { panelKey as panelsPanelKey } from "../src/studio/panels";

const here = path.dirname(fileURLToPath(import.meta.url));

function mapStore(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => (m.has(k) ? m.get(k)! : null), setItem: (k: string, v: string) => void m.set(k, v) };
}

test("the keys carry the studio's name and each has its name before R7", () => {
  assert.deepEqual([THEME_KEY, LOOK3D_KEY, LAST_PROJECT_KEY, panelKey("left")],
    ["stc.studio.theme", "stc.studio.look3d", "stc-studio:last-project", "stc.studio.panel.left"]);
  assert.deepEqual([THEME_KEY, LOOK3D_KEY, LAST_PROJECT_KEY, panelKey("left")].map(oldKeyOf),
    ["stc.studio-next.theme", "stc.studio-next.look3d", "stc-studio-next:last-project", "stc.studio-next.panel.left"]);
  assert.equal(oldKeyOf("stc.request.q1"), null);
  assert.equal(panelsPanelKey("right"), "stc.studio.panel.right");
});

test("an old key's value is taken over once when the new key is missing; the new key wins; the old one stays", () => {
  const s = mapStore({ "stc.studio-next.theme": "light", "stc-studio-next:last-project": "D:/p/Demo" });
  assert.equal(readKey(THEME_KEY, s), "light");
  assert.equal(s.m.get("stc.studio.theme"), "light", "written under the new key");
  assert.equal(s.m.get("stc.studio-next.theme"), "light", "the old key is left as it was");
  assert.equal(readKey(LAST_PROJECT_KEY, s), "D:/p/Demo");
  s.m.set("stc.studio.theme", "dark");
  assert.equal(readKey(THEME_KEY, s), "dark", "a value under the new name wins");
  assert.equal(readKey(panelKey("left"), s), null, "neither name: nothing");
  assert.equal(s.m.has("stc.studio.panel.left"), false);
  assert.equal(readKey(THEME_KEY, null), null);
});

test("a store that refuses reads or writes gives what it can", () => {
  const refusing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readKey(THEME_KEY, refusing), null);
  const readOnly = { getItem: (k: string) => (k === "stc.studio-next.look3d" ? "{\"look\":\"B\"}" : null), setItem: () => { throw new Error("full"); } };
  assert.equal(readKey(LOOK3D_KEY, readOnly), "{\"look\":\"B\"}");
});

test("the theme of a browser that kept it under the old name: the page and its first paint both read it", () => {
  assert.equal(readTheme(mapStore({ "stc.studio-next.theme": "light" })), "light");
  assert.equal(readTheme(mapStore({ "stc.studio-next.theme": "light", "stc.studio.theme": "dark" })), "dark");
  assert.equal(readTheme(mapStore()), "dark");
  const html = readFileSync(path.join(here, "..", "index.html"), "utf8");
  assert.ok(html.includes('localStorage.getItem("stc.studio.theme")') && html.includes('localStorage.getItem("stc.studio-next.theme")'),
    "index.html reads the new key, then the old one");
});
