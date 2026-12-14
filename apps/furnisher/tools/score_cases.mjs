// Furnishes every archive case of web/public/cases.json with the engine's own CLI (engines/furnisher, unchanged) and
// writes each case's apartment score into it (`score`, 0 to 100, rooms weighted by area; `failed`, rooms that could not
// take their furniture), so the archive list can show and sort by score. The request is the page's (web/src/model.ts
// requestOf). Run from the hub root after export_cases.py / export_walls.py:
//   . setup\env.ps1; node apps\furnisher\tools\score_cases.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = resolve(APP, "../../engines/furnisher/furnisher-cli.cjs");
const FILE = resolve(APP, "web/public/cases.json");
const data = JSON.parse(readFileSync(FILE, "utf8"));

const sa = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const r4 = (v) => Math.round(v * 10000) / 10000;

let n = 0;
for (const c of data.cases) {
  const rooms = c.rooms.filter((r) => r.furnisher && r.polygon.length >= 3);
  const req = {
    rooms: rooms.map((r) => ({ name: r.furnisher, polygon: (sa(r.polygon) < 0 ? [...r.polygon].reverse() : r.polygon).map(([x, y]) => [r4(x), r4(y)]), windows: r.windows, area: r.area, subtype: r.type })),
    doors: c.doors,
  };
  if (c.aptType) req.aptType = c.aptType;
  const out = spawnSync(process.execPath, [CLI], { input: JSON.stringify(req), encoding: "utf8", maxBuffer: 64 << 20 });
  const ans = JSON.parse(out.stdout);
  let w = 0, a = 0, failed = 0;
  rooms.forEach((r, i) => {
    const o = ans.rooms[i];
    const ok = o && !o.error && o.steps.length > 0 && o.steps.every((s) => s.optionCount >= 1);
    if (!ok) failed++;
    r.score = o && ok ? Math.round(o.score * 100) / 100 : 0;
    w += (o?.score ?? 0) * r.area; a += r.area;
  });
  c.score = a ? Math.round((w / a) * 100) / 100 : null;
  c.failed = failed;
  n++;
}
data.scored = { engine: JSON.parse(readFileSync(resolve(CLI, "../manifest.json"), "utf8")).set, note: "score: the apartment's Furnisher score, rooms weighted by area; rooms[].score: each furnished room's score; failed: rooms that could not take their furniture" };
writeFileSync(FILE, JSON.stringify(data));
console.log(`scored ${n} cases; ${data.cases.filter((c) => c.failed).length} with a room not furnished; start case 81a5b061: ${data.cases.find((c) => c.id === "81a5b061")?.score}`);
