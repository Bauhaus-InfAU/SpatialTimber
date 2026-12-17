import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { createServer, readApps, probe, portBusy, serviceNames, Launcher, TEXT, say } from "./server.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 18760;
const base = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(f, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(150); } return false; }

// ---- against the real hub: read-only, never starts or stops anything of the ensemble ----------------------------
test("the launcher's server on the real hub (read-only)", async (t) => {
  const server = createServer(PORT);
  await new Promise((ok) => server.listen(PORT, "127.0.0.1", ok));
  t.after(() => server.close());

  await t.test("health follows the contract", async () => {
    const h = await (await fetch(`${base}/api/health`)).json();
    assert.equal(h.ok, true);
    assert.equal(h.app, "launcher");
    assert.equal(h.gpu, false);
  });

  await t.test("lists the studio and the five tools, in order, without itself, with the model services marked", async () => {
    const { apps } = await (await fetch(`${base}/api/apps`)).json();
    assert.deepEqual(apps.map((a) => a.name), ["studio", "archive", "mix", "layout", "furnisher", "structure"]);
    for (const a of apps) {
      assert.ok(["running", "starting", "loading", "stopped", "ended", "error"].includes(a.state), `${a.name}: ${a.state}`);
      assert.ok(a.url.startsWith("http://127.0.0.1:"), a.name);
      assert.notEqual(a.owner, "here", `${a.name}: nothing was started from this test`);
    }
    assert.deepEqual(apps.filter((a) => a.service).map((a) => a.name).sort(), ["layout", "structure"]);
    assert.deepEqual(apps.find((a) => a.name === "structure").used_by.sort(), ["mix", "studio"]);
  });

  await t.test("the computer is measured", async () => {
    const c = await (await fetch(`${base}/api/computer`)).json();
    assert.ok(c.ram_total_gb > 0 && c.ram_used_gb > 0);
    assert.ok(["online", "offline"].includes(c.network));
    assert.equal(typeof c.public_access, "boolean");
    assert.ok(c.disk === null || c.disk.free_gb > 0);
  });

  await t.test("stopping what it did not start is refused, or asks for a confirmation it does not get here", async () => {
    const r = await fetch(`${base}/api/apps/studio/stop`, { method: "POST", headers: { origin: base } });
    assert.equal(r.status, 409);
  });

  await t.test("refuses a changing request from another site", async () => {
    for (const p of ["apps/studio/stop", "apps/layout/restart", "start-all", "stop-all", "setup-check"]) {
      const r = await fetch(`${base}/api/${p}`, { method: "POST", headers: { origin: "http://example.com" } });
      assert.equal(r.status, 403, p);
    }
  });

  await t.test("unknown app and unknown address", async () => {
    assert.equal((await fetch(`${base}/api/apps/nothing/start`, { method: "POST", headers: { origin: base } })).status, 404);
    assert.equal((await fetch(`${base}/api/apps/nothing/log`)).status, 404);
    assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
  });

  await t.test("does not serve files outside the page", async () => {
    const r = await fetch(`${base}/..%2f..%2fapp.json`);
    assert.ok([403, 404, 503].includes(r.status));
  });
});

test("probe and portBusy never throw on a closed port", async () => {
  assert.deepEqual(await probe("http://127.0.0.1:1/api/health", 500), { up: false, health: null });
  assert.equal(await portBusy(1), false);
});

// ---- a throwaway hub with two small servers: starts, stops and restarts for real -----------------------------------
const SVC = 18791, APP = 18792, FOREIGN = 18793;
const SRV = `import http from "node:http"; const [port, name] = process.argv.slice(2);
http.createServer((q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ ok: true, app: name, model: name === "svc" ? "ready" : undefined })); }).listen(Number(port), "127.0.0.1");
console.log(name + " up on " + port);`;

function fakeHub() {
  const hub = mkdtempSync(join(tmpdir(), "st-launcher-"));
  const app = (name, port, extra = {}) => {
    mkdirSync(join(hub, "apps", name), { recursive: true });
    writeFileSync(join(hub, "apps", name, "srv.mjs"), SRV);
    writeFileSync(join(hub, "apps", name, "app.json"), JSON.stringify({ name, title: name.toUpperCase(), port, health: `http://127.0.0.1:${port}/api/health`, start: { cwd: `apps/${name}`, command: `node srv.mjs ${port} ${name}` }, ...extra }));
  };
  app("svc", SVC);
  app("tool", APP, { uses: ["svc"] });
  app("nostart", 18794, { start: { cwd: ".", command: "TODO: later" } });
  return hub;
}

test("starting, stopping and restarting on a throwaway hub", async (t) => {
  const hub = fakeHub();
  const L = new Launcher({ hub });
  const state = async (n) => (await L.list()).find((a) => a.name === n);
  t.after(async () => {
    for (const n of ["tool", "svc"]) await L.stop(n, { confirm: true }).catch(() => {});
    rmSync(hub, { recursive: true, force: true });
  });

  await t.test("the model services are the ones others use", () => {
    assert.deepEqual(serviceNames(readApps(hub)), ["svc"]);
  });

  await t.test("the services start, once, however often it is asked", async () => {
    const [a, b, c] = await Promise.all([L.startServices(), L.startServices(), L.startServices()]);
    const pids = [a.svc, b.svc, c.svc].filter((x) => x.pid).map((x) => x.pid);
    assert.equal(new Set(pids).size, 1, "one start process");
    assert.ok(await until(async () => (await probe(`http://127.0.0.1:${SVC}/api/health`)).up));
    const again = await L.startServices();
    assert.equal(again.svc.already, true);
    assert.equal((await state("svc")).owner, "here");
    assert.equal((await state("svc")).service, true);
  });

  await t.test("an app with no start command is not started", async () => {
    const r = await L.start(readApps(hub).find((a) => a.name === "nostart"));
    assert.equal(r.ok, false);
    assert.equal(r.status, 409);
    assert.equal(r.code, "no_start_command");
  });

  await t.test("a port that something else holds is not started on", async () => {
    const foreign = http.createServer((q, r) => r.end("x")).listen(FOREIGN, "127.0.0.1");
    t.after(() => foreign.close());
    const a = { ...readApps(hub).find((x) => x.name === "tool"), name: "other", port: FOREIGN, health: `http://127.0.0.1:${FOREIGN}/nothing`, uses: [] };
    await wait(100);
    const r = await L.start(a, []);
    assert.equal(r.ok, true, "the foreign server answers below 500, so it counts as running");
    const b = { ...a, health: "" };
    const r2 = await L.start(b, []);
    assert.equal(r2.ok, false);
    assert.match(r2.error, /already answers on port/);
  });

  await t.test("an app starts, and its log can be read", async () => {
    const r = await L.start(readApps(hub).find((a) => a.name === "tool"));
    assert.equal(r.ok, true);
    assert.ok(await until(async () => (await state("tool")).state === "running"));
    const s = await state("tool");
    assert.equal(s.owner, "here");
    assert.deepEqual(s.uses, ["svc"]);
    assert.ok(await until(() => readFileSync(join(hub, "local", "logs", "tool.log"), "utf8").includes("tool up")));
  });

  await t.test("stopping a service that a running app uses asks first", async () => {
    const r = await L.stop("svc");
    assert.equal(r.ok, false);
    assert.equal(r.needs_confirm, true);
    assert.deepEqual(r.used_by, ["tool"]);
    assert.equal((await state("svc")).state, "running");
  });

  await t.test("what it started is kept and taken over by the next launcher", async () => {
    const L2 = new Launcher({ hub });
    const kept = await L2.restore();
    assert.deepEqual(kept.sort(), ["svc", "tool"]);
  });

  await t.test("restart: stopped, then started again on the same port", async () => {
    const before = (await state("tool")).since;
    const r = await L.restart("tool");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(await until(async () => (await state("tool")).state === "running"));
    assert.ok((await state("tool")).since > before);
  });

  await t.test("an app that ends by itself shows as ended, not restarted", async () => {
    const own = L.started.get("tool");
    spawn("taskkill", ["/PID", String(own.pid), "/T", "/F"], { windowsHide: true });
    assert.ok(await until(async () => (await state("tool")).state === "ended", 20000));
    const s = await state("tool");
    assert.equal(s.can_restart, true);
    assert.equal(s.owner, null);
  });

  await t.test("stop all: what it started goes, apps before the services, without asking", async () => {
    const apps = readApps(hub);
    await L.start(apps.find((a) => a.name === "tool"), apps);
    assert.ok(await until(async () => (await state("tool")).state === "running" && (await state("svc")).state === "running"));
    const r = await L.stopAll();
    assert.deepEqual(Object.keys(r).sort(), ["svc", "tool"]);
    assert.ok(r.svc.ok && r.tool.ok, JSON.stringify(r));
    assert.equal((await state("tool")).state, "stopped");
    assert.equal((await state("svc")).state, "stopped");
    await L.startServices();
    assert.ok(await until(async () => (await state("svc")).state === "running"));
  });

  await t.test("with no app using it, the service stops without asking, and the record goes", async () => {
    const r = await L.stop("svc");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal((await state("svc")).state, "stopped");
    assert.deepEqual(JSON.parse(readFileSync(join(hub, "local", "run", "launcher.json"), "utf8")).started, {});
  });
});

test("a second launcher on a taken port leaves without starting anything", async () => {
  const blocker = http.createServer((q, r) => r.end()).listen(18761, "127.0.0.1");
  try {
    await wait(100);
    const p = spawn(process.execPath, [join(HERE, "server.mjs")], { env: { ...process.env, ST_LAUNCHER_PORT: "18761", ST_LAUNCHER_NO_AUTOSTART: "1" } });
    let out = "";
    p.stdout.on("data", (d) => { out += d; });
    const code = await new Promise((ok) => p.on("exit", ok));
    assert.equal(code, 0);
    assert.match(out, /already runs/);
  } finally { blocker.close(); }
});

test("the server's sentences: every code has German, the English stays as it was, the page can read both", async () => {
  assert.deepEqual(Object.keys(TEXT.en).filter((k) => !(k in TEXT.de)), []);
  assert.deepEqual(Object.keys(TEXT.de).filter((k) => !(k in TEXT.en)), []);
  for (const [k, de] of Object.entries(TEXT.de)) assert.deepEqual(de.match(/\{\w+\}/g)?.sort() ?? [], TEXT.en[k].match(/\{\w+\}/g)?.sort() ?? [], k);
  assert.equal(say("port_busy", { port: 8765, app: "Design Studio" }), "Something already answers on port 8765, so Design Studio is not started a second time.");
  assert.equal(say("please_confirm"), "Please confirm.");
  const server = createServer(18762);
  await new Promise((ok) => server.listen(18762, "127.0.0.1", ok));
  try {
    assert.deepEqual(await (await fetch("http://127.0.0.1:18762/api/text")).json(), TEXT);
    const r = await fetch("http://127.0.0.1:18762/api/nothing");
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { ok: false, status: 404, error: "Not found", code: "not_found", params: {} });
  } finally { server.close(); }
});
