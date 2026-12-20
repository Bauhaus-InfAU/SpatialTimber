// The server against the real engine (engines/furnisher). Run (hub root, after . setup\env.ps1):
//   node --test apps/furnisher/server/test/
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 18774, BASE = `http://127.0.0.1:${PORT}`;
const cases = JSON.parse(readFileSync(resolve(APP, "web/public/cases.json"), "utf8")).cases;

/** The request as the page and the studio build it (web/src/model.ts requestOf, stc furn2.request_of). */
const requestOf = (c) => {
  const rooms = c.rooms.filter((r) => r.furnisher);
  return { rooms, req: { rooms: rooms.map((r) => ({ name: r.furnisher, polygon: r.polygon, windows: r.windows, area: r.area, subtype: r.type })), doors: c.doors, aptType: c.aptType } };
};

let srv;
test.before(async () => {
  srv = spawn(process.execPath, [resolve(APP, "server/server.mjs")], { env: { ...process.env, FURNISHER_PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((ok, no) => { srv.stdout.on("data", (d) => String(d).includes("furnisher: http") && ok()); srv.on("exit", (c) => no(new Error(`server ended with ${c}`))); setTimeout(() => no(new Error("server did not start")), 15000).unref(); });
});
test.after(() => { if (srv.exitCode === null) srv.kill(); });

test("health answers the contract", async () => {
  const h = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(h.ok, true); assert.equal(h.app, "furnisher"); assert.equal(h.gpu, false);
  assert.equal(h.engine.set, "furnisher-8b81e91");
  assert.equal(h.engine.cli_sha256, "2093db09ad848c7b144753d84cc67d764523c50a619445eafb910b698c852f02");
});

test("the start apartment scores as the studio judged it (93.63, every room furnished)", async () => {
  const c = cases.find((x) => x.id === "81a5b061");
  const { rooms, req } = requestOf(c);
  const r = await fetch(`${BASE}/api/furnish`, { method: "POST", body: JSON.stringify(req) });
  assert.equal(r.status, 200);
  const { answer, ms } = await r.json();
  assert.equal(answer.rooms.length, rooms.length);
  let w = 0, a = 0;
  answer.rooms.forEach((o, i) => { assert.ok(o.steps.every((s) => s.optionCount >= 1), `${o.name} furnished`); w += o.score * rooms[i].area; a += rooms[i].area; });
  assert.equal(Math.round((w / a) * 100) / 100, 93.63);
  assert.ok(ms < 5000, `answered in ${ms} ms`);
});

test("health shows the activity while a call runs, none when idle, and the warm CLI as a worker", async () => {
  const idle = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(idle.activity, undefined);
  assert.ok(idle.workers.some((w) => w.state === "ready" && w.pid > 0), JSON.stringify(idle.workers));
  const { req } = requestOf(cases.find((x) => x.id === "81a5b061"));
  const call = fetch(`${BASE}/api/furnish`, { method: "POST", body: JSON.stringify(req) });
  let seen = null;
  for (let i = 0; i < 200 && !seen; i++) { const h = await (await fetch(`${BASE}/api/health`)).json(); if (h.activity) seen = h.activity; }
  await (await call).json();
  assert.ok(seen, "activity seen during the call");
  assert.equal(seen.busy, true); assert.equal(seen.text, "Furnishing a plan"); assert.equal(seen.queue, 0);
  assert.ok(!Number.isNaN(Date.parse(seen.since)));
  assert.equal((await (await fetch(`${BASE}/api/health`)).json()).activity, undefined);
});

test("a request that is not JSON is refused with a reason", async () => {
  const r = await fetch(`${BASE}/api/furnish`, { method: "POST", body: "rooms?" });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /JSON/);
});

test("shutdown from this machine ends the server", async () => {
  const r = await fetch(`${BASE}/api/shutdown`, { method: "POST" });
  assert.equal(r.status, 200);
  await new Promise((ok) => (srv.exitCode !== null ? ok() : srv.on("exit", ok)));
  assert.equal(srv.exitCode, 0);
});
