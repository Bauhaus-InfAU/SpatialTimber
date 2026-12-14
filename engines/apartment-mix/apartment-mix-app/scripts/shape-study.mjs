#!/usr/bin/env node
/**
 * Shape study of an export file.
 *
 *   node scripts/shape-study.mjs export/1_export_40m_sym_sp.json
 *   node scripts/shape-study.mjs export/studies     (every *.json in a folder, plus index.html
 *                                                    and all.shapes.html — the general study over all of them)
 *   node scripts/shape-study.mjs                    (every *.json in export/)
 *
 * Reads the ranked options of an export (the floors as snapped together —
 * what the app shows), takes every unit outline, and groups identical
 * outlines per unit type. Two outlines are identical when they coincide
 * after translation or mirroring (the shape is the same, only its
 * handedness differs). The front door does not distinguish shapes, but
 * every door position a shape was seen with is drawn on its preview.
 *
 * Writes <export>.shapes.html next to the input.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const EPS = 1e-6;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------- geometry

/** Open ring (no repeated closing point), collinear points removed. */
function cleanRing(ring) {
  let p = ring.slice();
  if (p.length > 1 && Math.abs(p[0].x - p[p.length - 1].x) < EPS && Math.abs(p[0].y - p[p.length - 1].y) < EPS) p = p.slice(0, -1);
  // drop duplicate consecutive points
  p = p.filter((q, i) => {
    const prev = p[(i - 1 + p.length) % p.length];
    return Math.abs(q.x - prev.x) > EPS || Math.abs(q.y - prev.y) > EPS;
  });
  // drop collinear points
  let changed = true;
  while (changed && p.length > 3) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < EPS) {
        p.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return p;
}

function signedArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function bbox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of p) {
    x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y);
    x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * Canonical form of a ring: translated to the origin, counter-clockwise,
 * starting at the lexicographically smallest point. Same shape → same key.
 */
function canonical(p) {
  const b = bbox(p);
  let q = p.map((v) => ({ x: r3(v.x - b.x0), y: r3(v.y - b.y0) }));
  if (signedArea(q) < 0) q.reverse();
  let start = 0;
  for (let i = 1; i < q.length; i++) {
    if (q[i].x < q[start].x - EPS || (Math.abs(q[i].x - q[start].x) < EPS && q[i].y < q[start].y - EPS)) start = i;
  }
  q = q.slice(start).concat(q.slice(0, start));
  return { points: q, key: q.map((v) => `${v.x},${v.y}`).join(";") };
}

/**
 * Canonical form over the four mirror variants (identity, flip x, flip y,
 * both): the smallest key wins, so a shape and its mirror image share it.
 * Returns the chosen variant's points and a `map` that takes any world
 * point of the original unit into that canonical frame.
 */
function canonicalMirrored(p) {
  let best = null;
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const flipped = p.map((v) => ({ x: sx * v.x, y: sy * v.y }));
    const b = bbox(flipped);
    const can = canonical(flipped);
    if (!best || can.key < best.key) {
      best = {
        key: can.key,
        points: can.points,
        map: (v) => ({ x: r3(sx * v.x - b.x0), y: r3(sy * v.y - b.y0) }),
        mapDir: (v) => ({ x: sx * v.x, y: sy * v.y }),
      };
    }
  }
  return best;
}

// ---------------------------------------------------------------- study

/**
 * One study over one or several exports. `docs` are { doc, label }; with
 * several, a shape also records in how many exports it occurs.
 */
function study(docs) {
  const first = docs[0].doc;
  const grid = first.gridStep ?? 0.625;
  const typeOrder = first.types.map((t) => t.name);
  const colors = Object.fromEntries(first.types.map((t) => [t.name, t.color]));
  /** typeName → key → shape record */
  const groups = new Map();
  let unitCount = 0;
  let multiRing = 0;
  let optionCount = 0;

  for (const { doc, label } of docs) for (const opt of doc.options) {
    optionCount++;
    for (const fl of opt.floors) {
      for (const u of fl.units) {
        unitCount++;
        if (u.rings.length !== 1) multiRing++;
        const ring = cleanRing(u.rings[0]);
        if (ring.length < 3) continue;
        const can = canonicalMirrored(ring);
        const type = u.typeName;
        if (!groups.has(type)) groups.set(type, new Map());
        const g = groups.get(type);
        let rec = g.get(can.key);
        if (!rec) {
          const b = bbox(can.points);
          rec = {
            key: can.key,
            points: can.points,
            width: r3(b.w),
            height: r3(b.h),
            widthGrids: r3(b.w / grid),
            heightGrids: r3(b.h / grid),
            geometricArea: r3(Math.abs(signedArea(can.points))),
            corners: can.points.length,
            count: 0,
            options: new Set(),
            sources: new Set(),
            netMin: Infinity,
            netMax: -Infinity,
            plannedAs: {},
            floors: {},
            /** door key → { a, b, inward, count } in the canonical frame */
            doors: new Map(),
          };
          g.set(can.key, rec);
        }
        rec.count++;
        rec.options.add(label + "#" + opt.index);
        rec.sources.add(label);
        rec.netMin = Math.min(rec.netMin, u.area);
        rec.netMax = Math.max(rec.netMax, u.area);
        const planned = u.plannedAs ?? type;
        rec.plannedAs[planned] = (rec.plannedAs[planned] ?? 0) + 1;
        rec.floors[fl.floor] = (rec.floors[fl.floor] ?? 0) + 1;
        if (u.entrance) {
          const a = can.map(u.entrance.a), b = can.map(u.entrance.b), inward = can.mapDir(u.entrance.inward);
          const dk = `${a.x},${a.y}-${b.x},${b.y}`;
          const d = rec.doors.get(dk);
          if (d) d.count++;
          else rec.doors.set(dk, { a, b, inward, count: 1 });
        }
      }
    }
  }

  const types = [];
  for (const name of [...typeOrder, ...[...groups.keys()].filter((k) => !typeOrder.includes(k))]) {
    const g = groups.get(name);
    if (!g) continue;
    const shapes = [...g.values()]
      .map((s) => ({ ...s, options: s.options.size, sources: s.sources.size, netMin: r3(s.netMin), netMax: r3(s.netMax), doors: [...s.doors.values()].sort((a, b) => b.count - a.count) }))
      .sort((a, b) => b.count - a.count || a.geometricArea - b.geometricArea);
    const total = shapes.reduce((s, x) => s + x.count, 0);
    const spec = first.types.find((t) => t.name === name);
    types.push({
      name,
      color: colors[name] ?? "#888",
      units: total,
      distinct: shapes.length,
      rectangles: shapes.filter((s) => s.corners === 4).reduce((s, x) => s + x.count, 0),
      areaMin: Math.min(...shapes.map((s) => s.geometricArea)),
      areaMax: Math.max(...shapes.map((s) => s.geometricArea)),
      widthMin: Math.min(...shapes.map((s) => s.width)),
      widthMax: Math.max(...shapes.map((s) => s.width)),
      target: spec ? { targetArea: spec.targetArea, minArea: spec.minArea, maxArea: spec.maxArea } : null,
      shapes,
    });
  }

  return {
    grid,
    floors: first.building.floors,
    options: optionCount,
    exports: docs.length,
    exportNames: docs.map((d) => d.label),
    unitCount,
    multiRing,
    exportedAt: docs.length === 1 ? first.exportedAt : null,
    types,
  };
}

// ---------------------------------------------------------------- html

function html(title, data) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shape study — ${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light; --ink: #1b1b1b; --muted: #6b6b6b; --line: #ddd; --bg: #fafafa; --card: #fff; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: var(--bg); }
  header { padding: 20px 28px 12px; border-bottom: 1px solid var(--line); background: var(--card); position: sticky; top: 0; z-index: 2; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  h2 { margin: 28px 0 8px; font-size: 17px; display: flex; align-items: center; gap: 10px; }
  .swatch { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(0,0,0,.2); }
  .meta { color: var(--muted); }
  .controls { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 10px; align-items: center; }
  .controls label { display: inline-flex; gap: 6px; align-items: center; }
  main { padding: 8px 28px 60px; }
  table.summary { border-collapse: collapse; margin-top: 12px; font-variant-numeric: tabular-nums; }
  table.summary th, table.summary td { padding: 4px 12px 4px 0; text-align: right; border-bottom: 1px solid var(--line); }
  table.summary th:first-child, table.summary td:first-child { text-align: left; }
  table.summary th { font-weight: 600; color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 10px; }
  .card svg { width: 100%; height: auto; display: block; background: #f4f4f2; border-radius: 4px; }
  .card .dims { margin-top: 8px; font-variant-numeric: tabular-nums; }
  .card .dims b { font-weight: 600; }
  .card .sub { color: var(--muted); font-size: 12.5px; }
  .card .count { float: right; font-weight: 600; }
  .tag { display: inline-block; font-size: 11px; padding: 1px 6px; border-radius: 10px; background: #eee; color: #444; margin-left: 4px; }
  .tag.retyped { background: #fde9c9; color: #7a4b00; }
  .empty { color: var(--muted); font-style: italic; }
</style>
</head>
<body>
<header>
  <h1>Shape study — ${escapeHtml(title)}</h1>
  <div class="meta" id="meta"></div>
  <div class="controls">
    <label>Sort <select id="sort">
      <option value="count">by occurrences</option>
      <option value="area">by area</option>
      <option value="width">by width</option>
      <option value="corners">by corner count</option>
      <option value="sources">by number of exports</option>
    </select></label>
    <label><input type="checkbox" id="doors" checked> show doors</label>
    <label>Hide shapes seen fewer than <input type="number" id="min" value="1" min="1" style="width:4em"> times</label>
    <label>Scale <select id="scale">
      <option value="6">6 px / m</option>
      <option value="9" selected>9 px / m</option>
      <option value="12">12 px / m</option>
    </select></label>
  </div>
</header>
<main>
  <table class="summary" id="summary"></table>
  <div id="groups"></div>
</main>
<script>
const DATA = ${json};
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const grids = (m) => { const g = m / DATA.grid; return Number.isInteger(Math.round(g * 1000) / 1000) ? String(Math.round(g)) : f1(g); };

function shapeSvg(s, color, scale, showDoors) {
  const { points, width: w, height: h } = s;
  const pad = 6;
  const W = Math.max(...DATA.types.flatMap((t) => t.shapes.map((s) => s.width)));
  const H = Math.max(...DATA.types.flatMap((t) => t.shapes.map((s) => s.height)));
  const vw = W * scale + 2 * pad, vh = H * scale + 2 * pad;
  const ox = pad + (W - w) * scale / 2, oy = pad + (H - h) * scale / 2;
  // y up in the plan → flip
  const d = points.map((p, i) => (i ? "L" : "M") + (ox + p.x * scale).toFixed(1) + " " + (oy + (h - p.y) * scale).toFixed(1)).join(" ") + " Z";
  // grid lines every 5 grids for scale
  let gridLines = "";
  const step = DATA.grid * scale;
  for (let x = 0; x <= W * scale + 1e-6; x += step * 4) gridLines += '<line x1="' + (pad + x).toFixed(1) + '" y1="' + pad + '" x2="' + (pad + x).toFixed(1) + '" y2="' + (pad + H * scale).toFixed(1) + '" stroke="#e3e3df" stroke-width="0.5"/>';
  for (let y = 0; y <= H * scale + 1e-6; y += step * 4) gridLines += '<line x1="' + pad + '" y1="' + (pad + y).toFixed(1) + '" x2="' + (pad + W * scale).toFixed(1) + '" y2="' + (pad + y).toFixed(1) + '" stroke="#e3e3df" stroke-width="0.5"/>';
  // doors: every position this shape was seen with, opacity by share; a tick points inward
  let doors = "";
  if (showDoors) {
    const X = (p) => (ox + p.x * scale).toFixed(1), Y = (p) => (oy + (h - p.y) * scale).toFixed(1);
    for (const dr of s.doors) {
      const op = (0.35 + 0.65 * dr.count / s.count).toFixed(2);
      const mid = { x: (dr.a.x + dr.b.x) / 2, y: (dr.a.y + dr.b.y) / 2 };
      const tip = { x: mid.x + dr.inward.x * 0.6, y: mid.y + dr.inward.y * 0.6 };
      doors += '<g stroke="#b3261e" stroke-opacity="' + op + '" stroke-linecap="round"><line x1="' + X(dr.a) + '" y1="' + Y(dr.a) + '" x2="' + X(dr.b) + '" y2="' + Y(dr.b) + '" stroke-width="3.5"/>' +
        '<line x1="' + X(mid) + '" y1="' + Y(mid) + '" x2="' + X(tip) + '" y2="' + Y(tip) + '" stroke-width="1.2"/></g>';
    }
  }
  return '<svg viewBox="0 0 ' + vw.toFixed(1) + ' ' + vh.toFixed(1) + '">' + gridLines + '<path d="' + d + '" fill="' + color + '" fill-opacity="0.55" stroke="#222" stroke-width="1.2" stroke-linejoin="round"/>' + doors + '</svg>';
}

function render() {
  const sort = document.getElementById("sort").value;
  const showDoors = document.getElementById("doors").checked;
  const min = Math.max(1, Number(document.getElementById("min").value) || 1);
  const scale = Number(document.getElementById("scale").value);

  document.getElementById("meta").textContent =
    (DATA.exports > 1 ? DATA.exports + " exports, " : "") + DATA.options + " options × " + DATA.floors + " floors, " + DATA.unitCount + " unit outlines, grid " + DATA.grid + " m" +
    (DATA.exportedAt ? ", exported " + DATA.exportedAt.slice(0, 16).replace("T", " ") : "") +
    ". Identical = same outline after translation or mirroring; red marks are the door positions seen, darker = more often." + (DATA.multiRing ? " " + DATA.multiRing + " units with holes skipped." : "");

  const cmp = {
    count: (a, b) => b.count - a.count || a.geometricArea - b.geometricArea,
    area: (a, b) => a.geometricArea - b.geometricArea || b.count - a.count,
    width: (a, b) => a.width - b.width || a.height - b.height || b.count - a.count,
    corners: (a, b) => a.corners - b.corners || b.count - a.count,
    sources: (a, b) => b.sources - a.sources || b.count - a.count,
  }[sort];

  let sum = "<tr><th>Type</th><th>Units</th><th>Distinct shapes</th><th>Rectangles</th><th>Area min–max m²</th><th>Width min–max m</th><th>Brief target m²</th></tr>";
  for (const t of DATA.types) {
    sum += "<tr><td><span class=\\"swatch\\" style=\\"background:" + t.color + "\\"></span> " + t.name + "</td><td>" + t.units + "</td><td>" + t.distinct + "</td><td>" +
      Math.round(100 * t.rectangles / t.units) + " %</td><td>" + f1(t.areaMin) + " – " + f1(t.areaMax) + "</td><td>" + f2(t.widthMin) + " – " + f2(t.widthMax) + "</td><td>" +
      (t.target ? t.target.targetArea + " (" + t.target.minArea + "–" + t.target.maxArea + ")" : "–") + "</td></tr>";
  }
  document.getElementById("summary").innerHTML = sum;

  let out = "";
  for (const t of DATA.types) {
    const shapes = t.shapes.filter((s) => s.count >= min).sort(cmp);
    out += "<h2><span class=\\"swatch\\" style=\\"background:" + t.color + "\\"></span>" + t.name + " <span class=\\"meta\\">— " + shapes.length + " shapes shown of " + t.distinct + ", " + t.units + " units</span></h2>";
    if (!shapes.length) { out += "<p class=\\"empty\\">nothing above the threshold</p>"; continue; }
    out += "<div class=\\"grid\\">";
    for (const s of shapes) {
      const retyped = Object.entries(s.plannedAs).filter(([k]) => k !== t.name).reduce((a, [, v]) => a + v, 0);
      const floorsTxt = Object.entries(s.floors).sort().map(([k, v]) => "F" + (Number(k) + 1) + ": " + v).join(", ");
      out += "<div class=\\"card\\">" + shapeSvg(s, t.color, scale, showDoors) +
        "<div class=\\"dims\\"><span class=\\"count\\">× " + s.count + "</span><b>" + f2(s.width) + " × " + f2(s.height) + " m</b> <span class=\\"sub\\">(" + grids(s.width) + " × " + grids(s.height) + " grids)</span></div>" +
        "<div class=\\"dims\\">" + f1(s.geometricArea) + " m² outline <span class=\\"sub\\">· net " + (s.netMin === s.netMax ? f1(s.netMin) : f1(s.netMin) + "–" + f1(s.netMax)) + " m²</span></div>" +
        "<div class=\\"sub\\">" + s.corners + " corners · in " + s.options + " option" + (s.options === 1 ? "" : "s") +
        (DATA.exports > 1 ? " of " + s.sources + " export" + (s.sources === 1 ? "" : "s") : "") + " · " + floorsTxt +
        " · " + s.doors.length + " door position" + (s.doors.length === 1 ? "" : "s") +
        (retyped ? "<span class=\\"tag retyped\\">planned as other type ×" + retyped + "</span>" : "") +
        "</div></div>";
    }
    out += "</div>";
  }
  document.getElementById("groups").innerHTML = out;
}
for (const id of ["sort", "doors", "min", "scale"]) document.getElementById(id).addEventListener("input", render);
render();
</script>
</body>
</html>
`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------- main

function load(file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  if (doc.format !== "apartment-mix-layouts") throw new Error(`${file}: not an apartment-mix export`);
  return { doc, label: basename(file).replace(/\.json$/i, "") };
}

function run(file) {
  const { doc, label } = load(file);
  const data = study([{ doc, label }]);
  const out = join(dirname(file), label + ".shapes.html");
  writeFileSync(out, html(basename(file), data));
  console.log(`${basename(file)} → ${basename(out)}`);
  console.log(`  ${data.options} options, ${data.unitCount} unit outlines`);
  for (const t of data.types) {
    console.log(`  ${t.name.padEnd(3)} ${String(t.units).padStart(4)} units  ${String(t.distinct).padStart(3)} shapes  area ${t.areaMin.toFixed(1)}–${t.areaMax.toFixed(1)} m²  width ${t.widthMin.toFixed(2)}–${t.widthMax.toFixed(2)} m`);
  }
  const amber = doc.options.filter((o) => o.supports.awkward.length).length;
  const b = doc.building;
  const xs = b.contours.flatMap((c) => c.points.map((p) => p.x)), ys = b.contours.flatMap((c) => c.points.map((p) => p.y));
  return {
    file: basename(file),
    page: basename(out),
    width: r3(Math.max(...xs) - Math.min(...xs)),
    depth: r3(Math.max(...ys) - Math.min(...ys)),
    cores: b.cores.map((c) => c.type),
    shares: doc.types.map((t) => t.name + " " + (t.share ?? "?")),
    options: data.options,
    unitsPerOption: r3(data.unitCount / Math.max(1, data.options)),
    amber,
    types: data.types.map((t) => ({ name: t.name, units: t.units, distinct: t.distinct })),
  };
}

/** Overview of several studies in one folder: one row per export, linking to its page. */
function indexHtml(rows) {
  const typeNames = [...new Set(rows.flatMap((r) => r.types.map((t) => t.name)))];
  const head = ["Export", "W × D m", "Cores", "Options", "Units / option", "Options with amber", ...typeNames.map((n) => n + " shapes (units)")];
  const body = rows
    .map((r) => {
      const cells = [
        `<a href="${escapeHtml(r.page)}">${escapeHtml(r.file.replace(/\.json$/i, ""))}</a>`,
        `${r.width} × ${r.depth}`,
        `${r.cores.length} × ${escapeHtml([...new Set(r.cores)].join(", "))}`,
        r.options,
        r.unitsPerOption,
        r.amber,
        ...typeNames.map((n) => { const t = r.types.find((x) => x.name === n); return t ? `${t.distinct} (${t.units})` : "–"; }),
      ];
      return "<tr>" + cells.map((c, i) => `<td${i ? "" : ' class="name"'}>${c}</td>`).join("") + "</tr>";
    })
    .join("\n");
  const total = rows.reduce((acc, r) => { for (const t of r.types) { acc[t.name] = acc[t.name] ?? { units: 0 }; acc[t.name].units += t.units; } return acc; }, {});
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Shape studies — overview</title>
<style>
  body { margin: 0; padding: 24px 28px; font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1b1b1b; background: #fafafa; }
  h1 { font-size: 20px; margin: 0 0 6px; } .meta { color: #6b6b6b; margin-bottom: 14px; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; background: #fff; }
  th, td { padding: 5px 12px; border-bottom: 1px solid #ddd; text-align: right; white-space: nowrap; }
  th { position: sticky; top: 0; background: #fff; color: #6b6b6b; font-weight: 600; }
  td.name, th:first-child { text-align: left; } a { color: #124a87; }
  tr:hover td { background: #f3f6fa; }
</style></head><body>
<h1>Shape studies — overview</h1>
<p><a href="all.shapes.html"><b>General shape study</b> — all exports in this folder as one population</a></p>
<div class="meta">${rows.length} exports. "Shapes" = distinct outlines after translation or mirroring; in brackets the number of unit outlines they cover. Units in total: ${typeNames.map((n) => n + " " + (total[n]?.units ?? 0)).join(", ")}.</div>
<table><thead><tr>${head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>
${body}
</tbody></table>
</body></html>
`;
}

const args = process.argv.slice(2);
const expand = (a) => {
  const p = resolve(a);
  if (statSync(p).isDirectory()) return { dir: p, files: readdirSync(p).filter((f) => /\.json$/i.test(f)).sort().map((f) => join(p, f)) };
  return { dir: null, files: [p] };
};
const targets = args.length ? args.map(expand) : [expand("export")];
for (const t of targets) {
  if (!t.files.length) {
    console.error(`no export files in ${t.dir ?? "the given paths"}`);
    continue;
  }
  const rows = t.files.map(run);
  if (t.dir && rows.length > 1) {
    // General study: every option of every export in the folder as one population.
    const data = study(t.files.map(load));
    writeFileSync(join(t.dir, "all.shapes.html"), html(`all ${t.files.length} exports in ${basename(t.dir)}`, data));
    console.log(`→ ${join(basename(t.dir), "all.shapes.html")} (general study: ${data.options} options)`);
    for (const ty of data.types) console.log(`  ${ty.name.padEnd(3)} ${String(ty.units).padStart(5)} units  ${String(ty.distinct).padStart(3)} shapes  area ${ty.areaMin.toFixed(1)}–${ty.areaMax.toFixed(1)} m²  width ${ty.widthMin.toFixed(2)}–${ty.widthMax.toFixed(2)} m`);
    writeFileSync(join(t.dir, "index.html"), indexHtml(rows));
    console.log(`→ ${join(basename(t.dir), "index.html")} (${rows.length} studies)`);
  }
}
