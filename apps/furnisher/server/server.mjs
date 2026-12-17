// Server of the Furnisher app (docs/APP_CONTRACT.md, the common contract): 127.0.0.1:8774, the built page at /, and
//   GET  /api/health    {ok, app, engine {set, commit, cli_sha256, node}, gpu: false, workers, activity while a CLI call runs}
//                      (the page furnishes in its own worker: that is not seen here, nor need it be)
//   POST /api/furnish   a Furnisher request (rooms, doors, aptType) -> {answer, ms}; the engine's own CLI, unchanged
//   POST /api/shutdown  from localhost: ends the server and its children
//   GET  /api/docs/howoge.pdf  the HOWOGE guideline the rules refer to, only if the file is present at local/docs/howoge.pdf
//                      (copyrighted: never in git or the bundle; 404 when absent, so the page hides its link)
// The engine is engines/furnisher/furnisher-cli.cjs (furnisher-8130eaf), checked against its manifest at start. One CLI
// process is always started ahead and waits for its request, so a call does not pay for Node's start.
// Start (hub root or this app's folder): node apps/furnisher/server/server.mjs   (Node 20.11.0: . setup\env.ps1 first)
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, dirname, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, "..");
const HUB = resolve(APP, "../..");
const ENGINE_DIR = resolve(process.env.FURNISHER_ENGINE_DIR || resolve(HUB, "engines/furnisher"));
const DIST = resolve(APP, "web/dist");
const PORT = Number(process.env.FURNISHER_PORT || 8774);
const HOST = "127.0.0.1";
const TIMEOUT_MS = 30000;
const MAX_BODY = 2_000_000;
const HOWOGE = resolve(HUB, "local/docs/howoge.pdf");

// ---- the engine ---------------------------------------------------------------------------------------------------
const manifest = JSON.parse(readFileSync(resolve(ENGINE_DIR, "manifest.json"), "utf8"));
const CLI = resolve(ENGINE_DIR, "furnisher-cli.cjs");
const cliSha = createHash("sha256").update(readFileSync(CLI)).digest("hex");
if (cliSha !== manifest.files["furnisher-cli.cjs"].sha256) {
  console.error(`furnisher: ${CLI} has sha256 ${cliSha}, the manifest says ${manifest.files["furnisher-cli.cjs"].sha256}; not starting`);
  process.exit(2);
}
const ENGINE = { set: manifest.set, commit: manifest.source.commit, cli_sha256: cliSha, node: process.version, wanted_node: "v20.11.0" };
if (process.version !== "v20.11.0") console.warn(`furnisher: running on Node ${process.version}; the ensemble runs the engine on v20.11.0 (dot-source setup\\env.ps1)`);

const children = new Set();
let warm = null;
function startChild() {
  const c = spawn(process.execPath, [CLI], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const out = [], err = [];
  c.stdout.on("data", (d) => out.push(d));
  c.stderr.on("data", (d) => err.push(d));
  c.done = new Promise((res) => c.on("close", (code) => { children.delete(c); res({ code, out: Buffer.concat(out).toString("utf8"), err: Buffer.concat(err).toString("utf8") }); }));
  c.on("error", () => {});
  children.add(c);
  return c;
}
function takeChild() { const c = warm && warm.exitCode === null ? warm : startChild(); warm = startChild(); return c; }

// what the launcher's control panel reads (docs/APP_CONTRACT.md point 3): the CLI calls running now
const running = [];
function activity() {
  if (!running.length) return undefined;
  return { busy: true, text: running.length > 1 ? `Furnishing ${running.length} plans` : "Furnishing a plan", text_de: running.length > 1 ? `${running.length} Grundrisse werden möbliert` : "Ein Grundriss wird möbliert", queue: running.length - 1, since: new Date(Math.min(...running)).toISOString() };
}
const workers = () => [...children].map((c, i) => ({ name: `engine CLI ${i + 1}`, pid: c.pid, state: c === warm ? "ready" : "busy" }));

async function furnish(req) {
  const since = Date.now(); running.push(since);
  try { return await furnishNow(req); } finally { running.splice(running.indexOf(since), 1); }
}
async function furnishNow(req) {
  const c = takeChild();
  const t = performance.now();
  const timer = setTimeout(() => c.kill(), TIMEOUT_MS);
  c.stdin.end(JSON.stringify(req));
  const r = await c.done;
  clearTimeout(timer);
  const ms = performance.now() - t;
  let answer;
  try { answer = JSON.parse(r.out); } catch { throw new Error(`the engine gave no answer (exit ${r.code})${r.err ? ": " + r.err.slice(0, 400) : ""}`); }
  return { answer, ms };
}

// ---- http ---------------------------------------------------------------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon", ".map": "application/json" };
const send = (res, code, body, type = "application/json; charset=utf-8") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const local = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
const readBody = (req) => new Promise((ok, no) => { let n = 0; const b = []; req.on("data", (d) => { n += d.length; if (n > MAX_BODY) { no(new Error("request too large")); req.destroy(); } else b.push(d); }); req.on("end", () => ok(Buffer.concat(b).toString("utf8"))); req.on("error", no); });

function staticFile(res, url) {
  if (!existsSync(DIST)) return send(res, 503, "The page is not built yet: npm run build --workspace @spatialtimber/app-furnisher", "text/plain; charset=utf-8");
  let p = decodeURIComponent(url.split("?")[0]);
  if (p === "/" || p === "") p = "/index.html";
  const f = normalize(resolve(DIST, "." + p));
  if (!f.startsWith(DIST + sep) || !existsSync(f) || !statSync(f).isFile()) return send(res, 404, "not found", "text/plain; charset=utf-8");
  res.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream", "cache-control": p.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache" });
  res.end(readFileSync(f));
}

const server = createServer(async (req, res) => {
  try {
    const url = req.url || "/";
    if (url === "/api/health") return send(res, 200, { ok: true, app: "furnisher", engine: ENGINE, gpu: false, workers: workers(), activity: activity() });
    if (url === "/api/furnish" && req.method === "POST") {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: `not a JSON request: ${e.message}` }); }
      if (!body || !Array.isArray(body.rooms)) return send(res, 400, { error: "a request needs rooms: [{name, polygon}]" });
      try { return send(res, 200, await furnish(body)); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (url.split("?")[0] === "/api/docs/howoge.pdf" && (req.method === "GET" || req.method === "HEAD")) {
      if (!existsSync(HOWOGE)) return send(res, 404, { error: "the guideline is not on this machine" });
      res.writeHead(200, { "content-type": "application/pdf", "content-disposition": "inline; filename=\"howoge.pdf\"", "cache-control": "no-store" });
      return res.end(req.method === "HEAD" ? undefined : readFileSync(HOWOGE));
    }
    if (url === "/api/shutdown" && req.method === "POST") { if (!local(req)) return send(res, 403, { error: "only from this machine" }); send(res, 200, { ok: true }); return setTimeout(stop, 50); }
    if (url.startsWith("/api/")) return send(res, 404, { error: "no such route" });
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method not allowed" });
    return staticFile(res, url);
  } catch (e) { send(res, 500, { error: String(e?.message || e) }); }
});

function stop() {
  for (const c of children) { try { c.kill(); } catch { /* gone */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("SIGBREAK", stop);

server.listen(PORT, HOST, () => {
  warm = startChild();
  console.log(`furnisher: http://${HOST}:${PORT}/  engine ${ENGINE.set} (${ENGINE.commit.slice(0, 7)}, cli ${cliSha.slice(0, 12)}), node ${process.version}`);
});
