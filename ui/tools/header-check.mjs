// The header's fit on a real page, checked with a headless browser (APP_RULES, "The header never scrolls sideways").
//
//   node ui/tools/header-check.mjs <page address>      a tool's page, in English and German at each width
//   node ui/tools/header-check.mjs --gallery           every state of the header, in the gallery on 8790
//   options: --widths 1280,1366,...   --dpr 1.5   --wait 30000 (ms a page gets to report)   --browser <path to chrome.exe or msedge.exe>
//
// It needs a Chrome or Edge on the machine and nothing else. The page is opened with ?lang=..&st-check=header; AppHeader
// then measures itself (ui/src/headerCheck.ts) and writes the result into the page, which the browser hands back.
// Exit code 0 when every required case passes, 1 when one fails, 2 when the check could not run.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const gallery = args.includes("--gallery");
const VALUED = ["--widths", "--dpr", "--browser", "--url", "--wait"];
const page = args.find((a, i) => !a.startsWith("--") && !VALUED.includes(args[i - 1]));
const widths = opt("--widths", "1280,1366,1440,1536,1600,1920").split(",").map(Number);
const dpr = opt("--dpr", "1.5");
const BROWSERS = [opt("--browser"), process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
const browser = BROWSERS.find((p) => existsSync(p));
if (!browser) { console.error("No Chrome or Edge found; give one with --browser."); process.exit(2); }
if (!gallery && !page) { console.error("Give a page address (http://127.0.0.1:<port>/) or --gallery."); process.exit(2); }

// One headless browser for the whole run, driven over its DevTools protocol (WebSocket: global in Node 22, behind a flag
// in Node 20, so the script starts itself again with the flag when it must).
if (typeof WebSocket === "undefined") {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["--experimental-websocket", "--no-warnings", ...process.argv.slice(1)], { stdio: "inherit" });
  process.exit(r.status ?? 2);
}
const dir = mkdtempSync(join(tmpdir(), "st-header-check-"));
const chrome = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
  `--user-data-dir=${dir}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((ok, no) => {
  let buf = "";
  chrome.stderr.on("data", (d) => { buf += d; const m = /DevTools listening on (ws:\S+)/.exec(buf); if (m) ok(m[1]); });
  setTimeout(() => no(new Error("the browser did not start")), 20000);
}).catch((e) => { console.error(e.message); quit(2); });
const ws = new WebSocket(wsUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 0; const waiting = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(String(e.data)); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise((ok) => { const id = ++seq; waiting.set(id, ok); ws.send(JSON.stringify({ id, method, params, sessionId })); });
function quit(code) {
  try { ws?.close(); } catch { /* closed */ }
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(chrome.pid), "/t", "/f"]); else chrome.kill("SIGKILL");
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* the browser may still hold it */ }
  process.exit(code);
}
const wait = Number(opt("--wait", "30000"));
/** Opens \`url\` in a fresh tab at \`width\` CSS px and waits for the page to write its result. */
async function open(url, width) {
  const { result: { targetId } } = await send("Target.createTarget", { url: "about:blank" });
  const { result: { sessionId } } = await send("Target.attachToTarget", { targetId, flatten: true });
  try {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 1000, deviceScaleFactor: Number(dpr), mobile: false }, sessionId);
    await send("Page.navigate", { url }, sessionId);
    for (let t = 0; t < wait; t += 500) {
      await new Promise((r) => setTimeout(r, 500));
      const r = await send("Runtime.evaluate", { expression: "document.getElementById(\"st-header-check\")?.textContent ?? null", returnByValue: true }, sessionId);
      const v = r.result?.result?.value;
      if (v) return JSON.parse(v);
    }
    return { error: "the page wrote no result in time (is it on this ui, and does it show AppHeader?)" };
  } finally { await send("Target.closeTarget", { targetId }); }
}
const withParams = (u, p) => u + (u.includes("?") ? "&" : "?") + new URLSearchParams(p).toString();

let failed = 0, broken = 0;
if (gallery) {
  const r = await open(withParams(opt("--url", "http://127.0.0.1:8790/"), { "st-check": "gallery" }), 2200);
  if (r.error) { console.error("gallery: " + r.error); quit(2); }
  for (const row of r.rows) {
    const tag = row.ok ? "ok  " : row.required ? "FAIL" : "(no)";
    if (!row.ok && row.required) failed++;
    if (!row.ok || args.includes("--all")) console.log(`${tag} ${row.variant.padEnd(32)} ${String(row.width).padStart(5)} px ${row.lang}  step ${row.fit}  ${row.problems.join("; ")}`);
  }
  const req = r.rows.filter((x) => x.required);
  console.log(`gallery: ${req.length - failed} of ${req.length} required cases pass (dpr ${dpr})`);
} else {
  for (const lang of ["en", "de"]) for (const w of widths) {
    const r = await open(withParams(page, { lang, "st-check": "header" }), w);
    if (r.error) { broken++; console.log(`ERR  ${String(w).padStart(5)} px ${lang}  ${r.error}`); continue; }
    if (!r.ok) failed++;
    console.log(`${r.ok ? "ok  " : "FAIL"} ${String(w).padStart(5)} px ${lang} (shown ${r.lang})  step ${r.fit}  header ${r.scrollWidth}/${r.clientWidth}  logos end ${r.logosRight} of ${r.edge}${r.problems.length ? "  " + r.problems.join("; ") : ""}`);
  }
}
quit(broken ? 2 : failed ? 1 : 0);
