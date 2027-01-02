// Takes the pictures of the User Guide from the running tools, so that they can be taken again after a change.
//
//   node docs/guide/tools/shots.mjs            every tool
//   node docs/guide/tools/shots.mjs mix layout only these
//
// Needs: the tools running (setup\buttons\Start SpatialTimber.cmd, then "Start all"), Node 20, and Chrome or Edge
// (another browser: set GUIDE_BROWSER to its .exe). No packages. Each run uses a fresh browser profile, English, the dark
// theme, 1600 x 900. The Layout Generator keeps one session for every browser: its pictures start a run there, and the
// script refuses when designs are on the page (--clear-layout allows it); afterwards it puts the outline back.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = process.env.GUIDE_OUT || join(dirname(fileURLToPath(import.meta.url)), "..", "images");
const W = 1600, H = 900, SCALE = 1.25;
const PORTS = { home: 8760, archive: 8771, mix: 8772, layout: 8773, furnisher: 8774, structure: 8775 };
const BROWSER = [process.env.GUIDE_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => p && existsSync(p));
if (!BROWSER) throw new Error("No Chrome or Edge found. Set GUIDE_BROWSER to the browser's .exe.");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- a small client of the browser's own remote control (DevTools protocol over a pipe) --------------------------------
function launch(profile) {
  const proc = spawn(BROWSER, ["--remote-debugging-pipe", `--user-data-dir=${profile}`, "--headless=new", "--no-first-run",
    "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--force-color-profile=srgb", `--window-size=${W},${H}`, "about:blank"],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const waiting = new Map(); let id = 0, buf = "";
  proc.stdio[4].on("data", (d) => {
    buf += d.toString("utf8");
    for (let i; (i = buf.indexOf("\0")) >= 0; buf = buf.slice(i + 1)) {
      const m = JSON.parse(buf.slice(0, i)), w = m.id && waiting.get(m.id);
      if (w) { waiting.delete(m.id); m.error ? w.rej(new Error(`${w.method}: ${m.error.message}`)) : w.res(m.result); }
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    waiting.set(++id, { res, rej, method });
    proc.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
  return { send, close: () => new Promise((r) => { proc.on("exit", r); send("Browser.close").catch(() => proc.kill()); }) };
}

async function open(browser, tool) {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
  const js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (what, expression, s = 60) => {
    for (let i = 0; i < s * 4; i++) { if (await js(`(async () => !!(await (${expression})))()`)) return; await sleep(250); }
    throw new Error(`${tool}: waited ${s} s for ${what}`);
  };
  /** The middle of the first visible control whose text, label or title starts with `t` ("=t": is exactly t), or of a selector ("css:..."). */
  const at = async (t) => {
    const p = await js(`(() => {
      const t = ${JSON.stringify(t)}, see = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const e = t.startsWith("css:") ? [...document.querySelectorAll(t.slice(4))].find(see)
        : [...document.querySelectorAll("button,a,[role=button],[role=tab],summary,h1,h2,h3,span,div,p")].filter(see).find((e) =>
            [e.innerText, e.getAttribute("aria-label"), e.title].some((s) => { s = (s || "").trim().replace(/\\s+/g, " "); return t[0] === "=" ? s === t.slice(1) : s.startsWith(t); })
            && (e.matches("button,a,[role=button],[role=tab],summary") || e.children.length === 0));
      if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height };
    })()`);
    if (!p) throw new Error(`${tool}: "${t}" is not on the page`);
    return p;
  };
  const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...more });
  const point = async (p) => { if (typeof p !== "string") return p; const r = await at(p); return [r.x + r.w / 2, r.y + r.h / 2]; };
  const page = {
    js, until, at, sleep,
    async go() { await send("Page.navigate", { url: `http://127.0.0.1:${PORTS[tool]}/?lang=en` }); await sleep(1500); await until("the page", "document.querySelectorAll('button').length > 3"); await sleep(2500); },
    async click(p) { const [x, y] = await point(p); await mouse("mouseMoved", x, y, { button: "none" }); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); await sleep(700); },
    async drag(a, b) { const [x, y] = await point(a), [u, v] = await point(b); await mouse("mouseMoved", x, y, { button: "none" }); await mouse("mousePressed", x, y); for (let i = 1; i <= 12; i++) { await mouse("mouseMoved", x + (u - x) * i / 12, y + (v - y) * i / 12, { buttons: 1 }); await sleep(20); } await mouse("mouseReleased", u, v); await sleep(900); },
    /** One picture, with numbered marks: [[x, y] or "text", dx, dy]; the number is the place in the list. */
    async shot(name, marks = []) {
      const pts = [];
      for (const m of marks) { const [p, dx = 0, dy = 0] = Array.isArray(m) && typeof m[0] !== "number" ? m : [m]; if (typeof p === "string") { const r = await at(p); pts.push([r.x + dx, r.y + r.h / 2 + dy]); } else pts.push([p[0] + dx, p[1] + dy]); }
      await mouse("mouseMoved", 2, H - 2, { button: "none" }); await sleep(400);
      await js(`(() => { for (const [i, [x, y]] of ${JSON.stringify(pts)}.entries()) { const d = document.createElement("div"); d.className = "guide-mark"; d.textContent = i + 1;
        d.style.cssText = "position:fixed;z-index:2147483647;left:" + (x - 13) + "px;top:" + (y - 13) + "px;width:26px;height:26px;border-radius:50%;background:#FFD43B;color:#141413;font:700 15px/26px 'Segoe UI',sans-serif;text-align:center;box-shadow:0 0 0 2px #141413,0 2px 8px rgba(0,0,0,.6)"; document.body.append(d); } })()`);
      const { data } = await send("Page.captureScreenshot", { format: "webp", quality: 82 });
      writeFileSync(join(OUT, `${name}.webp`), Buffer.from(data, "base64"));
      await js(`document.querySelectorAll(".guide-mark").forEach((e) => e.remove())`);
      console.log(`  ${name}.webp`);
    },
  };
  return page;
}

// ---- what is photographed, per tool ------------------------------------------------------------------------------------
const { default: PICTURES } = await import("./pictures.mjs");

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const asked = process.argv.slice(2).filter((a) => !a.startsWith("--"));
mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "guide-"));
const browser = launch(profile);
let failed = 0;
for (const tool of asked.length ? asked : Object.keys(PICTURES)) {
  console.log(tool);
  try { if (!PICTURES[tool]) throw new Error(`no pictures for "${tool}"`); await PICTURES[tool](await open(browser, tool), flags); }
  catch (e) { failed++; console.error(`  FAILED: ${e.message}`); }
}
await browser.close();
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* the browser still holds a file; the system's temp folder is cleaned anyway */ }
process.exit(failed ? 1 : 0);
