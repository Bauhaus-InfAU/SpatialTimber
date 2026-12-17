// Server of Apartment Mix (the hub's app contract): 127.0.0.1:8772, the built page at /, and
//   GET  /api/health                  {ok, app, engine {set, commit, checked, node}, gpu: false, scores, structure, workers, activity}
//   POST /api/scores                  {doc}: furnishable and shape of the options from the Mix's own scores worker
//                                     (worker.py in local/envs/stc, stc.floorplan.option_scores, no studio, no GPU);
//                                     503 {why} while it is not available. Structure is not in it (the structure service).
//   POST /api/shutdown                from this machine: ends the server
// The engine (engines/apartment-mix, 0a3147a0) runs in the page, in a Web Worker, bundled at build time from the hub's
// runtime copy; at start the server checks that copy's source files against the engine's manifest and says so in health.
// Start (hub root or this app's folder): node apps/mix/server/server.mjs   (Node 20.11.0: . setup\env.ps1 first)
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, dirname, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, "..");
const HUB = resolve(APP, "../..");
const ENGINE_DIR = resolve(process.env.MIX_ENGINE_DIR || resolve(HUB, "engines/apartment-mix"));
const DIST = resolve(APP, "web/dist");
const PORT = Number(process.env.MIX_PORT || 8772);
const HOST = "127.0.0.1";
const MAX_BODY = 20_000_000;
const STRUCTURE = (process.env.MIX_STRUCTURE_URL || "http://127.0.0.1:8775").replace(/\/$/, "");

// ---- the engine copy, checked against its manifest -----------------------------------------------------------------
const manifest = JSON.parse(readFileSync(resolve(ENGINE_DIR, "manifest.json"), "utf8"));
const APP_DIR = resolve(ENGINE_DIR, manifest.path_in_repo || "apartment-mix-app");
const sources = Object.keys(manifest.files).filter((f) => f.startsWith("src/") && f.endsWith(".ts"));
const bad = sources.filter((f) => !existsSync(resolve(APP_DIR, f)) || createHash("sha256").update(readFileSync(resolve(APP_DIR, f))).digest("hex") !== manifest.files[f]);
if (bad.length) {
  console.error(`mix: the engine copy differs from its manifest in ${bad.join(", ")}; not starting`);
  process.exit(2);
}
const ENGINE = { set: `apartment-mix-${manifest.commit.slice(0, 7)}`, commit: manifest.commit, checked: sources.length, runs: "in the page (Web Worker)", node: process.version, wanted_node: "v20.11.0" };
if (process.version !== "v20.11.0") console.warn(`mix: running on Node ${process.version}; the ensemble runs on v20.11.0 (dot-source setup\\env.ps1)`);

// ---- http ---------------------------------------------------------------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".map": "application/json" };
const send = (res, code, body, type = "application/json; charset=utf-8") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const local = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
const readBody = (req) => new Promise((ok, no) => { let n = 0; const b = []; req.on("data", (d) => { n += d.length; if (n > MAX_BODY) { no(new Error("request too large")); req.destroy(); } else b.push(d); }); req.on("end", () => ok(Buffer.concat(b))); req.on("error", no); });

function staticFile(res, url) {
  if (!existsSync(DIST)) return send(res, 503, "The page is not built yet: npm run build --workspace @spatialtimber/app-mix", "text/plain; charset=utf-8");
  let p = decodeURIComponent(url.split("?")[0]);
  if (p === "/" || p === "") p = "/index.html";
  const f = normalize(resolve(DIST, "." + p));
  if (!f.startsWith(DIST + sep) || !existsSync(f) || !statSync(f).isFile()) return send(res, 404, "not found", "text/plain; charset=utf-8");
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": p.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache" });
  res.end(readFileSync(f));
}

// ---- the scores worker: one resident Python child, started with the server, JSON lines both ways -------------------
const STC_PY = process.env.MIX_STC_PYTHON || resolve(HUB, "local/envs/stc/Scripts/python.exe");
// The sentences this server sends, in English (text/en.json; the German beside it in text/de.json, filled by the page):
// each goes out as its English text, unchanged, with its code and the code's raw values (ui README, "Templates of a
// server's sentences").
const EN = JSON.parse(readFileSync(resolve(HERE, "text/en.json"), "utf8"));
const said = (code, params = {}) => ({ why: EN[code].replace(/\{(\w+)\}/g, (all, k) => (k in params ? String(params[k]) : all)), code, params });
const scores = { ready: false, ...said("starting"), proc: null, seq: 0, wait: new Map(), jobs: [] };
const whyOf = () => (scores.why ? { why: scores.why, code: scores.code, params: scores.params } : { ...said("not_available") });
// for the launcher's control panel: the worker and what it is scoring now
const workersOf = () => [{ name: "scores worker", pid: scores.proc?.pid ?? null, state: scores.proc ? (scores.ready ? "ready" : scores.code === "starting" ? "starting" : "not available") : "stopped" }];
const activityOf = () => { const j = scores.jobs[0]; return j ? { busy: true, text: `Scoring ${j.n} options`, text_de: `${j.n} Varianten werden bewertet`, queue: scores.jobs.length - 1, since: j.since } : undefined; };
function startWorker() {
  if (!existsSync(STC_PY)) { Object.assign(scores, said("no_env", { path: STC_PY })); return; }
  const env = { ...process.env, MIX_STRUCTURE_URL: STRUCTURE, STC_HOME: process.env.STC_HOME || resolve(HUB, "archive"), STC_SCRATCH: process.env.STC_SCRATCH || resolve(APP, ".state/stc"), PYTHONIOENCODING: "utf-8" };
  const p = spawn(STC_PY, ["-u", resolve(HERE, "worker.py")], { cwd: HERE, env, stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  scores.proc = p;
  createInterface({ input: p.stdout }).on("line", (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if ("ready" in m) { scores.ready = !!m.ready; Object.assign(scores, m.ready ? { why: "", code: undefined, params: undefined } : { why: m.why, code: m.code, params: m.params }); console.log(`mix: scores worker ${m.ready ? "ready" : "not available: " + m.why}`); return; }
    const w = scores.wait.get(m.id); if (w) { scores.wait.delete(m.id); w(m); }
  });
  p.on("exit", (code) => { scores.ready = false; Object.assign(scores, said("worker_ended", { code: String(code) })); scores.proc = null; for (const w of scores.wait.values()) w({ ok: false, error: scores.why, said: whyOf() }); scores.wait.clear(); });
}
const askWorker = (op, req, ms = 120000) => new Promise((ok) => {
  if (!scores.proc || !scores.ready) return ok({ ok: false, error: scores.why || "not available", said: whyOf() });
  const id = ++scores.seq, job = { id, n: req.doc?.options?.length ?? 0, since: new Date().toISOString() };
  scores.jobs.push(job);
  const end = () => { scores.jobs = scores.jobs.filter((j) => j !== job); };
  const t = setTimeout(() => { scores.wait.delete(id); end(); ok({ ok: false, error: "the scores worker took too long" }); }, ms);
  scores.wait.set(id, (m) => { clearTimeout(t); end(); ok(m); });
  scores.proc.stdin.write(JSON.stringify({ id, op, ...req }) + "\n");
});
if (process.env.MIX_SCORES !== "off") startWorker(); else Object.assign(scores, said("switched_off"));

/** The shared structure service answers the options form when its health says options: true (INTERFACE.md draft 1). */
async function structureUp() {
  try { const r = await fetch(`${STRUCTURE}/api/health`, { signal: AbortSignal.timeout(1500) }); return r.ok && (await r.json()).options === true; } catch { return false; }
}
// health answers at once (the contract): the structure service is asked in the background every 5 s, health reads the last answer
const peers = { structure: false };
const askPeers = async () => { peers.structure = await structureUp(); };
void askPeers();
setInterval(() => void askPeers(), 5000).unref();

const server = createServer(async (req, res) => {
  try {
    const url = (req.url || "/").split("?")[0];
    if (url === "/api/health") return send(res, 200, { ok: true, app: "mix", engine: ENGINE, gpu: false, scores: { ready: scores.ready, why: scores.why || undefined, code: scores.why ? scores.code : undefined, params: scores.why ? scores.params : undefined }, structure: { url: STRUCTURE, answering: peers.structure }, workers: workersOf(), activity: activityOf() });
    if (url === "/api/scores" && req.method === "POST") {
      let doc;
      try { doc = JSON.parse((await readBody(req)).toString("utf8")).doc; } catch (e) { return send(res, 400, { why: `not a JSON request: ${e.message}` }); }
      if (!doc || !Array.isArray(doc.options)) return send(res, 400, { why: "doc must be the Mix's options document" });
      const m = await askWorker("scores", { doc });
      return m.ok ? send(res, 200, m.result) : send(res, 503, m.said ?? { why: m.error });
    }
    // the picked option's slab load for the Structure measure: the structure service's own question, passed through
    if (url === "/api/structure/check" && req.method === "POST") {
      const body = await readBody(req);
      try {
        const r = await fetch(`${STRUCTURE}/api/structure/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(30000) });
        res.writeHead(r.status, { "Content-Type": "application/json" });
        return res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) { return send(res, 503, { why: `the structure service did not answer (${e?.name || "error"})` }); }
    }
    if (url === "/api/shutdown" && req.method === "POST") { if (!local(req)) return send(res, 403, { error: "only from this machine" }); send(res, 200, { ok: true }); return setTimeout(stop, 50); }
    if (url.startsWith("/api/")) return send(res, 404, { error: "no such route" });
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method not allowed" });
    return staticFile(res, url);
  } catch (e) { send(res, 500, { error: String(e?.message || e) }); }
});

function stop() {
  try { scores.proc?.stdin.end(); scores.proc?.kill(); } catch { /* gone */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("SIGBREAK", stop);

server.listen(PORT, HOST, () => {
  console.log(`mix: http://${HOST}:${PORT}/  engine ${ENGINE.set} (${sources.length} source files checked), structure ${STRUCTURE}, node ${process.version}`);
});
