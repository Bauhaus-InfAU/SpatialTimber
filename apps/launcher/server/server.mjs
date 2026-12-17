// SpatialTimber (home): the launcher's server. Plain Node, no packages.
// It serves the built page (../web/dist), reports the state of every app of the ensemble, starts, stops and restarts
// them, and reports the computer (graphics card, processor, memory, disk, network, public access).
//
//   node server.mjs                 listens on 127.0.0.1:8760, then starts the model services if they are not running
//   ST_LAUNCHER_PORT=18760 node server.mjs    another port (tests)
//   ST_LAUNCHER_NO_AUTOSTART=1      do not start the model services by itself
//   POST /api/stop-all              (from this machine only) stops what this launcher started, apps first
//
// Rules it keeps:
// - binds 127.0.0.1 only; nothing is fetched from outside;
// - it starts an app only with the command in that app's own app.json, and never twice: a running launcher, an app
//   that answers, a port in use or a start already under way are each a reason not to start again;
// - at its own start it starts the model services that are not running; the apps start on the operator's click;
// - it stops only what it started itself (the process tree of that start), or an app with its own `stop` command on
//   the operator's confirmed click; never a server someone else started; nothing restarts by itself;
// - what it started is kept in local\run\launcher.json, checked (process and command line) before it is trusted.

import http from "node:http";
import net from "node:net";
import os from "node:os";
import { spawn, execFile } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, openSync, closeSync, statSync, createReadStream, statfsSync, readSync, fstatSync } from "node:fs";
import { dirname, join, resolve, extname, sep, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const HUB = resolve(HERE, "..", "..", "..");
// ST_LAUNCHER_DIST: serve a page built elsewhere (a test beside the running launcher)
const DIST = process.env.ST_LAUNCHER_DIST ? resolve(process.env.ST_LAUNCHER_DIST) : resolve(HERE, "..", "web", "dist");
const HOST = "127.0.0.1";
/** The two model services (layout and structure), each loaded once and shared; every name in an app's `uses` counts as one too. */
const MODEL_SERVICES = ["layout", "structure"];
const ORDER = ["studio", "archive", "mix", "layout", "furnisher", "structure"];
const WIN = process.platform === "win32";
// The sentences this server sends: the English as ever (`error`, `note`, `network_note`) and beside it a `code` with raw
// `params`. The page says them in German from text/de.json, which it reads from GET /api/text (ui's serverText,
// APP_RULES 32). `status` in a result is the HTTP status.
export const TEXT = { en: JSON.parse(readFileSync(join(HERE, "text", "en.json"), "utf8")), de: JSON.parse(readFileSync(join(HERE, "text", "de.json"), "utf8")) };
export function say(code, params = {}) { return TEXT.en[code].replace(/\{(\w+)\}/g, (all, k) => (k in params ? String(params[k]) : all)); }
const fail = (status, code, params = {}, extra = {}) => ({ ok: false, status, ...extra, error: say(code, params), code, params });

/** Every app of the ensemble, from apps/<name>/app.json, in the order of docs/APP_CONTRACT.md. */
export function readApps(hub = HUB) {
  const dir = join(hub, "apps");
  const apps = [];
  const cmd = (c) => (c && typeof c.command === "string" && c.command && !c.command.startsWith("TODO") ? { cwd: join(hub, c.cwd ?? "."), command: c.command } : null);
  for (const name of readdirSync(dir)) {
    const file = join(dir, name, "app.json");
    if (!existsSync(file)) continue;
    try {
      const a = JSON.parse(readFileSync(file, "utf8"));
      if (a.name === "launcher") continue;
      const log = typeof a.log === "string" ? resolve(hub, a.log) : null;
      apps.push({
        name: a.name, title: a.title, description: a.description ?? "", port: a.port, health: a.health,
        needs_gpu: !!a.needs_gpu, note: a.note ?? "", uses: Array.isArray(a.uses) ? a.uses.filter((u) => typeof u === "string") : [],
        start: cmd(a.start), stop: cmd(a.stop), log: log && log.startsWith(hub + sep) ? log : null,
      });
    } catch (e) {
      apps.push({ name, title: name, description: "", port: 0, health: "", needs_gpu: false, note: "", uses: [], start: null, stop: null, log: null, error: say("app_json_unreadable", { message: e.message }), error_code: "app_json_unreadable", error_params: { message: e.message } });
    }
  }
  const rank = (n) => { const i = ORDER.indexOf(n); return i < 0 ? ORDER.length : i; };
  return apps.sort((x, y) => rank(x.name) - rank(y.name) || x.name.localeCompare(y.name));
}

/** The model services among the apps: the two above and anything another app names in `uses`. */
export function serviceNames(apps) {
  const names = new Set(apps.map((a) => a.name));
  return [...new Set([...MODEL_SERVICES, ...apps.flatMap((a) => a.uses)])].filter((n) => names.has(n));
}

/** Ask an app's health address. Returns { up, health } and never throws. */
export async function probe(url, ms = 1500) {
  if (!url) return { up: false, health: null };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "manual" });
    let health = null;
    if ((r.headers.get("content-type") ?? "").includes("json")) { try { health = await r.json(); } catch { /* not json */ } }
    return { up: r.status < 500, health };
  } catch { return { up: false, health: null }; }
  finally { clearTimeout(t); }
}

/** Whether something listens on 127.0.0.1:port (an app still starting, or another program). */
export function portBusy(port, ms = 700) {
  return new Promise((done) => {
    if (!port) return done(false);
    const s = net.connect({ host: HOST, port });
    const end = (v) => { s.destroy(); done(v); };
    s.setTimeout(ms, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
}

function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const run = (file, args, opts = {}) => new Promise((done) => execFile(file, args, { windowsHide: true, timeout: 10000, maxBuffer: 4 << 20, ...opts }, (err, stdout, stderr) => done({ err, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") })));

/** Name and command line of processes, to check that a recorded pid still is what this launcher started. */
async function processInfo(pids) {
  if (!pids.length) return new Map();
  if (!WIN) return new Map(pids.filter(alive).map((p) => [p, { name: "", commandLine: "" }]));
  const filter = pids.map((p) => `ProcessId=${Number(p)}`).join(" OR ");
  const { stdout } = await run("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter '${filter}' | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress`]);
  let rows = [];
  try { rows = JSON.parse(stdout || "[]"); } catch { /* none */ }
  if (!Array.isArray(rows)) rows = [rows];
  return new Map(rows.map((r) => [r.ProcessId, { name: r.Name ?? "", commandLine: r.CommandLine ?? "" }]));
}

/** The last `n` lines of a text file, reading at most its last 64 KB. */
function tail(file, n = 80) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size, len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split(/\r?\n/);
    if (size > len) lines.shift();
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines.slice(-n);
  } finally { closeSync(fd); }
}

export class Launcher {
  constructor({ hub = HUB } = {}) {
    this.hub = hub;
    this.logs = join(hub, "local", "logs");
    this.runDir = join(hub, "local", "run");
    this.stateFile = join(this.runDir, "launcher.json");
    /** name -> { pid, port, startedAt, log, command } for what this launcher started */
    this.started = new Map();
    /** name -> { at, code } for an app that ended without being asked to */
    this.ended = new Map();
    this.stopping = new Set();
    /** name -> the promise of a start under way, so two clicks or two calls never start twice */
    this.pending = new Map();
    this.cpuLast = null;
  }

  apps() { return readApps(this.hub); }

  persist() {
    mkdirSync(this.runDir, { recursive: true });
    writeFileSync(this.stateFile, JSON.stringify({ started: Object.fromEntries(this.started) }, null, 1));
  }

  /** Take over what an earlier run of the launcher started, if each process still is that start (pid and command). */
  async restore() {
    let saved = {};
    try { saved = JSON.parse(readFileSync(this.stateFile, "utf8")).started ?? {}; } catch { return []; }
    const info = await processInfo(Object.values(saved).map((r) => r.pid));
    const kept = [];
    for (const [name, r] of Object.entries(saved)) {
      const p = info.get(r.pid);
      if (p && (!WIN || p.commandLine.includes(r.command))) { this.started.set(name, r); kept.push(name); }
    }
    this.persist();
    return kept;
  }

  /** Start an app unless it already runs or starts; its model services first. Never throws. */
  start(a, apps = this.apps()) {
    if (this.pending.has(a.name)) return this.pending.get(a.name);
    const job = this.#start(a, apps).finally(() => this.pending.delete(a.name));
    this.pending.set(a.name, job);
    return job;
  }

  async #start(a, apps) {
    for (const u of a.uses) {
      const s = apps.find((x) => x.name === u);
      if (s && s.name !== a.name) await this.start(s, apps); // a service that cannot start does not stop the app
    }
    const own = this.started.get(a.name);
    if (own && alive(own.pid)) return { ok: true, already: true };
    if ((await probe(a.health)).up) return { ok: true, already: true };
    if (await portBusy(a.port)) return fail(409, "port_busy", { port: a.port, app: a.title });
    if (!a.start) return fail(409, "no_start_command", { app: a.title });
    mkdirSync(this.logs, { recursive: true });
    const log = join(this.logs, `${a.name}.log`);
    const out = openSync(log, "a");
    // The command comes from the app's own app.json in this repository, never from a request.
    const child = spawn(a.start.command, { cwd: a.start.cwd, shell: true, windowsHide: true, stdio: ["ignore", out, out], env: process.env });
    closeSync(out);
    const rec = { pid: child.pid, port: a.port, startedAt: Date.now(), log, command: a.start.command };
    this.started.set(a.name, rec);
    this.ended.delete(a.name);
    this.persist();
    child.on("error", () => { if (this.started.get(a.name) === rec) { this.started.delete(a.name); this.persist(); } });
    child.on("exit", (code) => this.#exited(a, rec, code));
    child.unref();
    return { ok: true, pid: child.pid };
  }

  /** A start process ended: handed over to its own keeper (the app answers) or ended unexpectedly. */
  async #exited(a, rec, code) {
    if (this.started.get(a.name) !== rec) return;
    this.started.delete(a.name);
    this.persist();
    if (this.stopping.has(a.name)) return;
    await wait(1500);
    if (!(await probe(a.health)).up) this.ended.set(a.name, { at: Date.now(), code });
  }

  /** Start the model services that are not running (the launcher's own start). */
  async startServices() {
    const apps = this.apps();
    const out = {};
    for (const n of serviceNames(apps)) out[n] = await this.start(apps.find((a) => a.name === n), apps);
    return out;
  }

  /** Start all: the model services first, then every app that is not running. */
  async startAll() {
    const apps = this.apps();
    const services = serviceNames(apps);
    const out = {};
    for (const n of services) out[n] = await this.start(apps.find((a) => a.name === n), apps);
    await Promise.all(apps.filter((a) => !services.includes(a.name)).map(async (a) => { out[a.name] = await this.start(a, apps); }));
    return out;
  }

  /** Stop everything this launcher started, the apps before the model services (setup\stop_launcher.ps1 calls it before
   *  it ends the launcher). An app started elsewhere or by its own script is left running. */
  async stopAll() {
    const apps = this.apps();
    const services = serviceNames(apps);
    const mine = apps.filter((a) => this.started.has(a.name));
    const out = {};
    for (const group of [mine.filter((a) => !services.includes(a.name)), mine.filter((a) => services.includes(a.name))])
      await Promise.all(group.map(async (a) => { out[a.name] = await this.stop(a.name, { confirm: true }); }));
    return out;
  }

  /** Who could stop an app now, and whether the operator must confirm first. */
  async #stopPlan(a, apps, states) {
    const own = this.started.get(a.name);
    const up = states.get(a.name)?.up;
    if (!own && !(a.stop && up)) return fail(409, "not_started_here", { app: a.title });
    const users = apps.filter((x) => x.uses.includes(a.name) && states.get(x.name)?.up).map((x) => x.name);
    return { ok: true, own, users, script: !own };
  }

  async #states(apps) {
    const r = await Promise.all(apps.map((a) => probe(a.health)));
    return new Map(apps.map((a, i) => [a.name, r[i]]));
  }

  /** Stop an app: what this launcher started (its process tree), or through the app's own `stop` command. A model
   *  service that a running app uses, and a stop by script, need `confirm`. */
  async stop(name, { confirm = false } = {}) {
    const apps = this.apps();
    const a = apps.find((x) => x.name === name);
    if (!a) return fail(404, "no_such_app");
    const plan = await this.#stopPlan(a, apps, await this.#states(apps));
    if (!plan.ok) return plan;
    if (!confirm && (plan.users.length || plan.script)) return fail(409, "please_confirm", {}, { needs_confirm: true, used_by: plan.users, by_script: plan.script });
    this.stopping.add(name);
    try {
      if (plan.own) {
        const info = await processInfo([plan.own.pid]);
        const p = info.get(plan.own.pid);
        if (p && (!WIN || p.commandLine.includes(plan.own.command))) {
          if (WIN) await run("taskkill", ["/PID", String(plan.own.pid), "/T", "/F"]);
          else { try { process.kill(plan.own.pid); } catch { /* gone */ } }
        }
        this.started.delete(name);
        this.persist();
      } else {
        const r = await run(a.stop.command, [], { cwd: a.stop.cwd, shell: true, timeout: 120000 });
        if (r.err && !(await this.#gone(a, 1000))) return fail(500, "stop_failed", { app: a.title, output: (r.stderr || r.stdout || String(r.err.message)).trim().split(/\r?\n/).slice(-3).join(" ") });
      }
      this.ended.delete(name);
      await this.#gone(a, 15000);
      return { ok: true };
    } finally { this.stopping.delete(name); }
  }

  async #gone(a, ms) {
    const until = Date.now() + ms;
    do { if (!(await probe(a.health, 800)).up && !(await portBusy(a.port))) return true; await wait(300); } while (Date.now() < until);
    return false;
  }

  /** Restart: stop (same confirmations), wait until the port is free, start again. An app that ended is just started. */
  async restart(name, { confirm = false } = {}) {
    const apps = this.apps();
    const a = apps.find((x) => x.name === name);
    if (!a) return fail(404, "no_such_app");
    if (!a.start) return fail(409, "no_start_command", { app: a.title });
    const states = await this.#states(apps);
    if (states.get(name)?.up || this.started.has(name)) {
      const s = await this.stop(name, { confirm });
      if (!s.ok) return s;
    }
    return this.start(a, apps);
  }

  /** Every app with its live state, for the page. */
  async list() {
    const apps = this.apps();
    const services = serviceNames(apps);
    const states = await this.#states(apps);
    return apps.map((a) => {
      const { up, health } = states.get(a.name);
      let own = this.started.get(a.name);
      if (own && !alive(own.pid)) { // a start restored from an earlier launcher has no exit event: check here
        this.started.delete(a.name); this.persist();
        if (!up && !this.stopping.has(a.name)) this.ended.set(a.name, { at: Date.now(), code: null });
        own = undefined;
      }
      const model = health && typeof health.model === "string" ? health.model : null;
      const state = up
        ? (health && (health.ok === false || model === "failed") ? "error" : model === "loading" ? "loading" : "running")
        : own || this.pending.has(a.name) ? "starting" : this.ended.has(a.name) ? "ended" : "stopped";
      const owner = up || own ? (own ? "here" : a.stop ? "script" : "elsewhere") : null;
      const busy = this.pending.has(a.name) || this.stopping.has(a.name);
      const canStop = !busy && (!!own || (up && !!a.stop));
      return {
        name: a.name, title: a.title, description: a.description, port: a.port, url: a.port ? `http://${HOST}:${a.port}/` : "",
        needs_gpu: a.needs_gpu, service: services.includes(a.name), state, owner, busy,
        can_start: !busy && !up && !own && !!a.start, can_stop: canStop, can_restart: !!a.start && (canStop || state === "ended"),
        uses: a.uses, used_by: apps.filter((x) => x.uses.includes(a.name)).map((x) => x.name),
        model, activity: health?.activity ?? null, workers: Array.isArray(health?.workers) ? health.workers : null,
        since: own ? own.startedAt : null, ended_at: this.ended.get(a.name)?.at ?? null,
        engine: health?.engine ?? null, note: a.start ? "" : say("note_no_start_command"), note_code: a.start ? null : "note_no_start_command", error: a.error ?? null,
        error_code: a.error_code ?? null, error_params: a.error_params ?? null,
        has_log: !!this.logOf(a),
      };
    });
  }

  logOf(a) {
    const own = this.started.get(a.name);
    for (const f of [own?.log, a.log, join(this.logs, `${a.name}.log`)]) if (f && existsSync(f)) return f;
    return null;
  }

  /** The graphics card, processor, memory, disk, network and public access, measured now. */
  async computer() {
    const [cards, caddy] = await Promise.all([gpu(), WIN ? run("tasklist", ["/FI", "IMAGENAME eq caddy.exe", "/NH"]) : Promise.resolve({ stdout: "" })]);
    const t = os.cpus().reduce((s, c) => { const v = c.times; s.idle += v.idle; s.all += v.user + v.nice + v.sys + v.irq + v.idle; return s; }, { idle: 0, all: 0 });
    const last = this.cpuLast; this.cpuLast = t;
    const cpu = last && t.all > last.all ? Math.round(100 * (1 - (t.idle - last.idle) / (t.all - last.all))) : null;
    let disk = null;
    try { const s = statfsSync(this.hub); disk = { free_gb: (s.bavail * s.bsize) / 2 ** 30, total_gb: (s.blocks * s.bsize) / 2 ** 30, drive: WIN ? this.hub.slice(0, 2) : "/" }; } catch { /* unknown */ }
    const ifs = Object.entries(os.networkInterfaces()).filter(([, v]) => (v ?? []).some((x) => !x.internal && x.family === "IPv4" && !x.address.startsWith("169.254.")));
    const tailscale = ifs.some(([n]) => /tailscale/i.test(n));
    return {
      cards, cpu_pct: cpu, ram_used_gb: (os.totalmem() - os.freemem()) / 2 ** 30, ram_total_gb: os.totalmem() / 2 ** 30, disk,
      network: ifs.length ? "online" : "offline", network_note: tailscale ? say("network_tailscale") : "", network_note_code: tailscale ? "network_tailscale" : null, public_access: /caddy\.exe/i.test(caddy.stdout),
    };
  }

  /** setup\check.ps1, read-only, on the operator's click. */
  async setupCheck() {
    const script = join(this.hub, "setup", "check.ps1");
    if (!existsSync(script)) return { ok: false, output: "setup\\check.ps1 is missing." };
    const r = await run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script], { timeout: 60000 });
    const output = (r.stdout + (r.stderr ? `\n${r.stderr}` : "")).trim();
    const lines = output.split(/\r?\n/);
    return { ok: !r.err, summary: lines[lines.length - 1] ?? "", output };
  }
}

/** The graphics card's memory, from nvidia-smi; null where there is none. */
function gpu() {
  return new Promise((done) => {
    execFile("nvidia-smi", ["--query-gpu=name,memory.used,memory.total,utilization.gpu", "--format=csv,noheader,nounits"], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err) return done(null);
      done(stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => {
        const [name, used, total, util] = l.split(",").map((s) => s.trim());
        return { name, used_mib: Number(used), total_mib: Number(total), util_pct: Number(util) };
      }));
    });
  });
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".map": "application/json" };

function sendJson(res, code, body) {
  const s = JSON.stringify(body);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(s) });
  res.end(s);
}

function serveFile(req, res) {
  let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = resolve(DIST, "." + rel);
  if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || !statSync(file).isFile()) {
    if (!existsSync(join(DIST, "index.html"))) { res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("The page is not built yet: run `npm run build` in the hub root."); return; }
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found"); return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" });
  createReadStream(file).pipe(res);
}

/** A changing request must come from the launcher's own page (or its dev page), not from another site in the browser. */
function ownOrigin(req, port) {
  const o = req.headers.origin;
  if (!o) return (req.headers.host ?? "") === `${HOST}:${port}` || (req.headers.host ?? "") === `localhost:${port}`;
  return [`http://${HOST}:${port}`, `http://localhost:${port}`, `http://${HOST}:${port + 1000}`, `http://localhost:${port + 1000}`].includes(o);
}

function readBody(req, max = 4096) {
  return new Promise((done) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > max) req.destroy(); });
    req.on("end", () => { try { done(s ? JSON.parse(s) : {}); } catch { done({}); } });
    req.on("error", () => done({}));
  });
}

const answer = (res, r) => sendJson(res, r.ok ? 200 : r.status ?? 500, r);

export function createServer(port, launcher = new Launcher()) {
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://x").pathname;
      if (req.method === "GET" && path === "/api/health") return sendJson(res, 200, { ok: true, app: "launcher", engine: { apps: launcher.apps().length }, gpu: false });
      if (req.method === "GET" && path === "/api/apps") return sendJson(res, 200, { apps: await launcher.list() });
      if (req.method === "GET" && path === "/api/text") return sendJson(res, 200, TEXT);
      if (req.method === "GET" && path === "/api/computer") return sendJson(res, 200, await launcher.computer());
      const lg = /^\/api\/apps\/([a-z0-9_-]+)\/log$/.exec(path);
      if (lg && req.method === "GET") {
        const a = launcher.apps().find((x) => x.name === lg[1]);
        if (!a) return answer(res, fail(404, "no_such_app"));
        const f = launcher.logOf(a);
        if (!f) return sendJson(res, 200, { ok: true, file: null, lines: [] });
        return sendJson(res, 200, { ok: true, file: relative(launcher.hub, f), lines: tail(f, 80) });
      }
      if (req.method === "POST" && (path.startsWith("/api/apps/") || path === "/api/start-all" || path === "/api/stop-all" || path === "/api/setup-check")) {
        if (!ownOrigin(req, port)) return answer(res, fail(403, "foreign_origin"));
        if (path === "/api/start-all") return sendJson(res, 200, { ok: true, results: await launcher.startAll() });
        if (path === "/api/stop-all") return sendJson(res, 200, { ok: true, results: await launcher.stopAll() });
        if (path === "/api/setup-check") return sendJson(res, 200, await launcher.setupCheck());
        const m = /^\/api\/apps\/([a-z0-9_-]+)\/(start|stop|restart)$/.exec(path);
        if (!m) return answer(res, fail(404, "not_found"));
        const body = await readBody(req);
        const a = launcher.apps().find((x) => x.name === m[1]);
        if (!a) return answer(res, fail(404, "no_such_app"));
        if (m[2] === "start") return answer(res, await launcher.start(a));
        if (m[2] === "stop") return answer(res, await launcher.stop(a.name, { confirm: body.confirm === true }));
        return answer(res, await launcher.restart(a.name, { confirm: body.confirm === true }));
      }
      if (path.startsWith("/api/")) return answer(res, fail(404, "not_found"));
      if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405).end(); return; }
      serveFile(req, res);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: String(e && e.message ? e.message : e) });
    }
  });
  server.launcher = launcher;
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.ST_LAUNCHER_PORT ?? 8760);
  const server = createServer(port);
  // A second launcher finds the port taken and leaves, before it could start anything: starting it several times is
  // harmless.
  server.once("error", (e) => {
    if (e.code === "EADDRINUSE") { console.log(`SpatialTimber (home) already runs on http://${HOST}:${port}/; this second start does nothing.`); process.exit(0); }
    throw e;
  });
  server.listen(port, HOST, async () => {
    console.log(`SpatialTimber (home) on http://${HOST}:${port}/`);
    const kept = await server.launcher.restore();
    if (kept.length) console.log(`taken over from the last run: ${kept.join(", ")}`);
    if (process.env.ST_LAUNCHER_NO_AUTOSTART) return;
    const r = await server.launcher.startServices();
    for (const [n, x] of Object.entries(r)) console.log(`model service ${n}: ${x.ok ? (x.already ? "already running" : `started, process ${x.pid}`) : x.error}`);
  });
}
