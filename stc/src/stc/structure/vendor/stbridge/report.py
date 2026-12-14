"""Self-contained HTML report: the top options, walls coloured by utilization."""

from __future__ import annotations

import html
import json

import numpy as np

from .encode import SUPPORT_CH, slab_ch, xwall_ch, ywall_ch


def _option_data(x: np.ndarray, real: np.ndarray, n_floors: int) -> list:
    floors = []
    for k in range(n_floors):
        walls = []
        for kind, ch in (("x", xwall_ch(k)), ("y", ywall_ch(k))):
            rr, cc = np.nonzero(x[ch])
            walls += [[kind, int(r), int(c), round(float(real[ch, r, c]), 3)] for r, c in zip(rr, cc)]
        floors.append(walls)
    return floors


def write_report(path, export, x, real, ms, top, settings, name, floor_order=None) -> None:
    n_floors = len(export["options"][0]["floors"])
    slab = x[0, slab_ch(0)] > 0
    rr, cc = np.nonzero(slab | (x[0, SUPPORT_CH] > 0))
    bbox = [int(rr.min()), int(rr.max()) + 1, int(cc.min()), int(cc.max()) + 1]
    data = {
        "bbox": bbox,
        "slab": np.argwhere(slab).tolist(),
        "supports": np.argwhere(x[0, SUPPORT_CH] > 0).tolist(),
        "floors": n_floors,
        "options": [
            {
                "rank": rank,
                "index": export["options"][i]["index"],
                "layoutRank": export["options"][i]["rank"],
                "order": [k + 1 for k in floor_order[i]] if floor_order else None,
                "m": ms[i].as_dict(),
                "walls": _option_data(x[i], real[i], n_floors),
            }
            for rank, i in enumerate(top, 1)
        ],
    }
    title = html.escape(str(name).replace("\\", "/").split("/")[-1])
    page = TEMPLATE.replace("%%TITLE%%", title).replace("%%DATA%%", json.dumps(data, separators=(",", ":")))
    page = page.replace("%%SETTINGS%%", html.escape(
        f"Fassadenwände {'an' if settings.facade_walls else 'aus'} · Kernwände {'an' if settings.core_walls else 'aus'} · "
        f"Geschosstausch {'an' if settings.permute_floors else 'aus'} · Ranking nach {settings.rank_by} · "
        f"{len(ms)} Optionen, {sum(m.feasible for m in ms)} innerhalb der Grenzwerte"))
    with open(path, "w", encoding="utf-8") as f:
        f.write(page)


TEMPLATE = """<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Surrogate Ranking</title>
<style>
:root { --ink:#141413; --paper:#F0EEE6; --kraft:#E3DACC; --mute:#6f6c63; --rule:#C2C0B6;
        --clay:#D97757; --sage:#788C5D; --card:#fbfaf6; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --ink:#ecebe4; --paper:#1b1b19; --kraft:#34312b; --mute:#a19d92; --rule:#45433d; --card:#232320; } }
:root[data-theme="dark"] { --ink:#ecebe4; --paper:#1b1b19; --kraft:#34312b; --mute:#a19d92; --rule:#45433d; --card:#232320; }
* { box-sizing:border-box; }
body { margin:0; padding:16px; background:var(--paper); color:var(--ink);
       font:14px/1.45 Inter, system-ui, sans-serif; }
h1 { font-size:18px; margin:0 0 2px; }
.sub { color:var(--mute); margin-bottom:16px; }
.sub a { color:var(--clay); }
.lab { text-transform:uppercase; letter-spacing:.16em; font-size:11px; color:var(--mute); }
.num { font-family:'JetBrains Mono', ui-monospace, monospace; }
.card { background:var(--card); border:1px solid var(--rule); border-radius:8px; padding:12px; margin-bottom:12px; }
.head { display:flex; flex-wrap:wrap; gap:6px 18px; align-items:baseline; margin-bottom:8px; }
.head b { font-size:15px; }
.ok { color:var(--sage); } .bad { color:var(--clay); }
.floors { display:flex; flex-wrap:wrap; gap:10px; }
.floors figure { margin:0; flex:1 1 320px; min-width:0; }
canvas { width:100%; height:auto; display:block; }
.legend { display:flex; align-items:center; gap:8px; margin:0 0 14px; }
.bar { width:180px; height:10px; border-radius:2px;
       background:linear-gradient(90deg,#4f8a5b,#e2c14b 50%,#d9583b 90%,#7a1f12); }
</style></head><body>
<h1>Surrogate Ranking · %%TITLE%%</h1>
<div class="sub">%%SETTINGS%% · <a href="ranking.csv" download>ranking.csv</a></div>
<div class="legend"><span class="lab">Ausnutzung</span><span class="num">0</span><span class="bar"></span><span class="num">≥1.1</span></div>
<div id="list"></div>
<script>
const D = %%DATA%%;
const [r0, r1, c0, c1] = D.bbox;
const S = 10, PAD = 6;
function col(u) {
  const t = Math.max(0, Math.min(1, u / 1.1));
  const stops = [[0,[79,138,91]],[.5,[226,193,75]],[.9,[217,88,59]],[1,[122,31,18]]];
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
    const [a, ca] = stops[i-1], [b, cb] = stops[i], f = (t - a) / (b - a);
    return `rgb(${ca.map((v, k) => Math.round(v + f * (cb[k] - v))).join(',')})`;
  }
}
function draw(cv, walls) {
  const w = (c1 - c0) * S + 2 * PAD, h = (r1 - r0) * S + 2 * PAD;
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), css = getComputedStyle(document.documentElement);
  const X = c => PAD + (c - c0) * S, Y = r => h - PAD - (r - r0) * S;   // world y up
  g.fillStyle = css.getPropertyValue('--kraft');
  for (const [r, c] of D.slab) g.fillRect(X(c), Y(r + 1), S, S);
  g.lineCap = 'butt'; g.lineWidth = 3;
  for (const [k, r, c, u] of walls) {
    g.strokeStyle = col(u); g.beginPath();
    g.moveTo(X(c), Y(r));
    k === 'x' ? g.lineTo(X(c + 1), Y(r)) : g.lineTo(X(c), Y(r + 1));
    g.stroke();
  }
  g.fillStyle = css.getPropertyValue('--ink');
  for (const [r, c] of D.supports) { g.beginPath(); g.arc(X(c), Y(r), 2.5, 0, 7); g.fill(); }
}
const list = document.getElementById('list');
for (const o of D.options) {
  const m = o.m, el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `<div class="head"><b>#${o.rank}</b>
    <span><span class="lab">Option</span> <span class="num">${o.index}</span> <span class="lab">Layout-Rang</span> <span class="num">${o.layoutRank}</span></span>
    <span class="${m.feasible ? 'ok' : 'bad'}">${m.feasible ? 'Grenzwerte eingehalten' : 'Grenzwerte überschritten'}</span>
    <span><span class="lab">max</span> <span class="num">${m.max_util.toFixed(2)}</span></span>
    <span><span class="lab">p99</span> <span class="num">${m.p99_util.toFixed(2)}</span></span>
    <span><span class="lab">überlastet</span> <span class="num">${m.overloaded_px} px</span></span>
    <span><span class="lab">Verformung</span> <span class="num">${m.max_disp_mm.toFixed(1)} mm</span></span>
    <span><span class="lab">Wände</span> <span class="num">${m.wall_m.toFixed(0)} m</span></span></div>
    <div class="floors"></div>`;
  const fl = el.querySelector('.floors');
  o.walls.forEach((walls, k) => {
    const f = document.createElement('figure');
    const src = o.order ? ` · Export-Geschoss ${o.order[k]}` : '';
    f.innerHTML = `<div class="lab">${k === 0 ? 'Geschoss 1 (unten)' : 'Geschoss ' + (k + 1)}${src}</div><canvas></canvas>`;
    fl.appendChild(f); draw(f.querySelector('canvas'), walls);
  });
  list.appendChild(el);
}
</script></body></html>
"""
