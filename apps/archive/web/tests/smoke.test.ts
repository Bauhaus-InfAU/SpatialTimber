import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The contract the launcher reads (app.json and /api/health).
test("app.json names this app and its port", () => {
  const app = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8"));
  assert.equal(app.name, "archive");
  assert.equal(app.port, 8771);
  assert.ok(app.health.endsWith("/api/health"));
});
test("app.json starts this app's own server in the hub's stc environment", () => {
  const app = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8"));
  assert.equal(app.start.cwd, "apps/archive");
  assert.match(app.start.command, /local\\envs\\stc\\Scripts\\python\.exe server\\server\.py$/);
  assert.equal(app.needs_gpu, false);
});

test("the server's routes are the ones the page calls", () => {
  const api = readFileSync(new URL("../src/api.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../../server/server.py", import.meta.url), "utf8");
  for (const route of ["/api/interiors", "/api/interior/", "/api/outline", "/api/search"]) {
    assert.ok(api.includes(route), `page calls ${route}`);
    assert.ok(server.includes(`"${route}`), `server serves ${route}`);
  }
});
