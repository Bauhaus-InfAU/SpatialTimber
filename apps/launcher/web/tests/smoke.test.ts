import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The contract the launcher reads: every app's app.json (see the README of apps/launcher).
test("app.json names this app and its port", () => {
  const app = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8"));
  assert.equal(app.name, "launcher");
  assert.equal(app.port, 8760);
  assert.ok(app.health.endsWith("/api/health"));
});