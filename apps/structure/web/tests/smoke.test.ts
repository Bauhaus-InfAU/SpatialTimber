import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The contract the launcher reads (app.json).
test("app.json names this app and its port", () => {
  const app = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8"));
  assert.equal(app.name, "structure");
  assert.equal(app.port, 8775);
  assert.ok(app.health.endsWith("/api/health"));
});