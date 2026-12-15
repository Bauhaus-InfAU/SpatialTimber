// The server's contract. Run (hub root, after . setup\env.ps1): node --test apps/mix/server/test/
// The structure service is pointed at a port nothing listens on (never the served one); the scores worker is the real one.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 18772, BASE = `http://127.0.0.1:${PORT}`;

let srv;
test.before(async () => {
  srv = spawn(process.execPath, [resolve(APP, "server/server.mjs")], { env: { ...process.env, MIX_PORT: String(PORT), MIX_STRUCTURE_URL: "http://127.0.0.1:18799" }, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((ok, no) => { srv.stdout.on("data", (d) => String(d).includes("mix: http") && ok()); srv.on("exit", (c) => no(new Error(`server ended with ${c}`))); setTimeout(() => no(new Error("server did not start")), 15000).unref(); });
});
test.after(() => { if (srv.exitCode === null) srv.kill(); });

test("health answers the contract and names the checked engine", async () => {
  const h = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(h.ok, true); assert.equal(h.app, "mix"); assert.equal(h.gpu, false);
  assert.equal(h.engine.set, "apartment-mix-15b671a");
  assert.match(h.engine.commit, /^15b671af/);
  assert.equal(h.studio, undefined);   // no other app is asked
  assert.equal(h.structure.answering, false);
  assert.ok(Array.isArray(h.workers) && h.workers[0].name === "scores worker");
  assert.equal(h.activity, undefined);   // idle: left out
});

test("the studio route is gone: an app asks no other app", async () => {
  const r = await fetch(`${BASE}/api/studio/mix_scores`, { method: "POST", body: JSON.stringify({ doc: {} }) });
  assert.equal(r.status, 404);
});

test("a scores request that is not JSON is refused with a reason", async () => {
  const r = await fetch(`${BASE}/api/scores`, { method: "POST", body: "scores?" });
  assert.equal(r.status, 400);
  assert.match((await r.json()).why, /JSON/);
});

test("own scores: a bad doc is refused; three real options are scored without any other app", async () => {
  const bad = await fetch(`${BASE}/api/scores`, { method: "POST", body: JSON.stringify({ doc: {} }) });
  assert.equal(bad.status, 400);
  // the worker is the real one (local/envs/stc, stc.floorplan.option_scores); the structure service is pointed nowhere
  let h; for (let i = 0; i < 60; i++) { h = await (await fetch(`${BASE}/api/health`)).json(); if (h.scores.ready || h.scores.why !== "starting") break; await new Promise((ok) => setTimeout(ok, 250)); }
  assert.equal(h.scores.ready, true, `the scores worker is not ready: ${h.scores.why}`);
  const doc = JSON.parse(readFileSync(resolve(APP, "server/test/fixtures/bar-3-options.json"), "utf8"));
  const s = await (await fetch(`${BASE}/api/scores`, { method: "POST", body: JSON.stringify({ doc }) })).json();
  assert.equal(s.options.length, 3);
  for (const o of s.options) {
    assert.ok(o.furnishable.available === false || typeof o.furnishable.share === "number");
    assert.ok(typeof o.shape.value === "number" && o.shape.value > 0 && o.shape.value <= 1);
    assert.equal(o.structure.state, "not available");          // no structure service: said so, not invented
    assert.ok(typeof o.total === "number");                     // total of what there is
  }
  assert.deepEqual([...s.options.map((o) => o.rank)].sort(), [1, 2, 3]);
});

test("unknown routes and the page", async () => {
  assert.equal((await fetch(`${BASE}/api/nothing`)).status, 404);
  const page = await fetch(`${BASE}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root">/);
});

test("shutdown from this machine ends the server", async () => {
  const ended = new Promise((ok) => srv.on("exit", ok));
  assert.equal((await fetch(`${BASE}/api/shutdown`, { method: "POST" })).status, 200);
  assert.equal(await ended, 0);
});
