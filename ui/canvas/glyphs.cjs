// Proposal boards: three new directions for the app glyphs: a complete redesign that works
// small and large, animated, and stands out. Run after gen.cjs: node ui/canvas/glyphs.cjs. Writes into ui/canvas/project/.
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "project");
const TOOLS = [
  { k: "studio", name: "Design Studio", line: "From a rooftop to a furnished, checked timber extension.", c: "#D97757", L: "D" },
  { k: "archive", name: "Apartment Archive", line: "The pool of designed and measured apartment interiors.", c: "#EBC9B7", L: "A" },
  { k: "mix", name: "Apartment Mix", line: "Floors subdivided into apartments for a target mix.", c: "#8FA36F", L: "M" },
  { k: "layout", name: "Layout Generator", line: "A trained model draws room layouts for an apartment.", c: "#6A9BCC", L: "L" },
  { k: "furnisher", name: "Furnisher", line: "Automatic furnishing as a test of a floor plan.", c: "#CF9F52", L: "F" },
  { k: "structure", name: "Structure Check", line: "A learned estimate of the structural utilisation in an instant.", c: "#E3DACC", L: "S" },
];
const r2 = (n) => Math.round(n * 100) / 100;

// ---------- A: cells on the plan grid ----------
// 4 x 4 cells; per cell: 0 ghost, 1 dim, 2 main; anim: a class per cell with a delay
const CELLS = {
  studio: { p: ["0220", "1111", "1111", "1111"], anim: (i, j, v) => (v === 2 ? ["drop", 0.15 * j] : null) },
  archive: { p: ["1111", "1111", "2222", "1111"], anim: (i, j) => ["scan", 0.5 * i + 0.06 * j] },
  mix: { p: ["2211", "2211", "1122", "1122"], anim: (i, j, v) => ["swap", 0.12 * (i + j)] },
  layout: { p: ["2212", "2212", "1112", "1122"], anim: (i, j) => ["grow", 0.09 * (i * 4 + j)] },
  furnisher: { p: ["1121", "2111", "1112", "1211"], anim: (i, j, v) => (v === 2 ? ["drop", 0.25 * (i + j)] : null) },
  structure: { p: ["2112", "2112", "2112", "2112"], anim: (i, j, v) => (v === 2 ? ["load", 0.22 * i] : null) },
};
function cellsSvg(t, anim) {
  const s = CELLS[t.k]; let out = "";
  s.p.forEach((row, i) => [...row].forEach((ch, j) => {
    const v = +ch; const x = 2 + j * 9.5, y = 2 + i * 9.5;
    const fill = v === 2 ? t.c : v === 1 ? `color-mix(in srgb, ${t.c} 28%, transparent)` : "rgba(236,233,225,.06)";
    const a = anim && s.anim(i, j, v);
    out += `<rect x="${x}" y="${y}" width="8.5" height="8.5" rx="1.2" fill="${fill}"${a ? ` class="a-${a[0]}" style="animation-delay:${r2(a[1])}s"` : ""}/>`;
  }));
  return `<svg viewBox="0 0 42 42" class="g">${out}</svg>`;
}

// ---------- B: isometric timber blocks ----------
const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
const P = (x, y, z) => [r2(21 + (x - y) * C30 * 3.1), r2(27 + (x + y) * S30 * 3.1 - z * 3.1)];
function box(x, y, z, w, d, h, col, cls = "", delay = 0) {
  const pts = (a) => a.map((p) => P(...p).join(",")).join(" ");
  const top = pts([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]);
  const left = pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]]);
  const right = pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]]);
  return `<g${cls ? ` class="${cls}" style="animation-delay:${delay}s"` : ""}><polygon points="${left}" fill="color-mix(in srgb, ${col} 62%, #000)"/><polygon points="${right}" fill="color-mix(in srgb, ${col} 80%, #000)"/><polygon points="${top}" fill="${col}"/></g>`;
}
const BASE = "#5A5650";
const BLOCKS = {
  studio: (c, a) => box(-3, -3, 0, 6, 6, 3.2, BASE) + box(-2, -2, 3.2, 4, 4, 1.6, c, a ? "a-land" : ""),
  archive: (c, a) => box(-3, -3, 0, 6, 6, 0.7, BASE) + box(-3, -3, 1.6, 6, 6, 0.7, c, a ? "a-slide" : "") + box(-3, -3, 3.2, 6, 6, 0.7, BASE),
  mix: (c, a) => box(-3, -3, 0.6, 2, 6, 0.8, c, a ? "a-part" : "", 0) + box(-1, -3, 0.6, 2, 6, 0.8, "color-mix(in srgb, " + c + " 55%, #ECE9E1)", a ? "a-part" : "", 0.15) + box(1, -3, 0.6, 2, 6, 0.8, "color-mix(in srgb, " + c + " 35%, #3A3833)", a ? "a-part" : "", 0.3),
  layout: (c, a) => box(-3, -3, 0, 6, 6, 0.6, BASE) + box(-3, -0.15, 0.6, 6, 0.3, 1.6, c, a ? "a-rise" : "", 0) + box(0.4, -3, 0.6, 0.3, 2.85, 1.6, c, a ? "a-rise" : "", 0.25) + box(-1.6, 0.15, 0.6, 0.3, 2.85, 1.6, c, a ? "a-rise" : "", 0.5),
  furnisher: (c, a) => box(-3, -3, 0, 6, 6, 0.6, BASE) + box(-2.4, -2.4, 0.6, 2.2, 1.2, 0.8, c, a ? "a-drop" : "", 0) + box(0.8, -2.2, 0.6, 1.4, 1.4, 1.2, c, a ? "a-drop" : "", 0.3) + box(-1.8, 0.9, 0.6, 3.6, 1.4, 0.6, c, a ? "a-drop" : "", 0.6),
  structure: (c, a) => [[-3, -3], [2.4, -3], [-3, 2.4], [2.4, 2.4]].map(([x, y]) => box(x, y, 0, 0.6, 0.6, 3, BASE)).join("") + box(-3, -3, 3, 6, 6, 0.8, c, a ? "a-pulse" : ""),
};
const blocksSvg = (t, anim) => `<svg viewBox="0 0 42 42" class="g">${BLOCKS[t.k](t.c, anim)}</svg>`;

// ---------- B, second round (alternatives for the studio, the layout generator 2d
// on a single floor, simple furniture in the furnisher, a structure that does not read as a table) ----------
const WALL = "#8A857C";
const mixc = (c, p, o) => `color-mix(in srgb, ${c} ${p}%, ${o})`;
const heat = (v) => mixc("#D97757", Math.round(v * 100), "#E3DACC");
const A = (cls, a, d = 0) => (a ? [cls, d] : ["", 0]);
const bx = (x, y, z, w, d, h, col, a, cls, delay) => box(x, y, z, w, d, h, col, ...(a ? [cls, delay || 0] : []));
function arrow(x, y, z, len, a) {
  const [tx, ty] = P(x, y, z), [, sy] = P(x, y, z + len);
  return `<g${a ? ' class="a-push"' : ""}><path d="M${tx} ${r2(sy)}V${r2(ty - 2)}" stroke="#ECE9E1" stroke-width="1.3"/><polygon points="${r2(tx - 1.8)},${r2(ty - 2.6)} ${r2(tx + 1.8)},${r2(ty - 2.6)} ${tx},${r2(ty)}" fill="#ECE9E1"/></g>`;
}
// a floor of apartments, each a union of boxes (L shapes too), drawn back to front: box A is behind B when it ends
// before B starts along x or y (the viewer looks from +x +y)
function floorOf(apts, z, h, a, cls, delay) {
  const boxes = apts.flatMap(([col, rs]) => rs.map(([x, y, w, d]) => ({ x, y, w, d, col })));
  const behind = (A, B) => A.x + A.w <= B.x + 1e-6 || A.y + A.d <= B.y + 1e-6;
  const order = [], left = [...boxes];
  while (left.length) { const i = left.findIndex((A) => !left.some((B) => B !== A && behind(B, A))); order.push(left.splice(i < 0 ? 0 : i, 1)[0]); }
  return (a ? `<g class="${cls}" style="animation-delay:${delay}s">` : "<g>") + box(-3, -3, z, 6, 6, 0.18, "#3A3833") + order.map((b) => box(b.x, b.y, z + 0.18, b.w, b.d, h, b.col)).join("") + "</g>";
}
const T1R = "#EBC9B7", T2R = "#D97757", T3R = "#788C5D", T4R = "#6A9BCC";
const FLOORS = [
  [[T2R, [[-3, -3, 3.5, 2.5], [-3, -0.5, 2, 3.5]]], [T1R, [[0.5, -3, 2.5, 3.5]]], [T3R, [[-1, -0.5, 1.5, 1], [-1, 0.5, 4, 2.5]]]],
  [[T4R, [[-3, -3, 2.5, 6]]], [T2R, [[-0.5, -3, 3.5, 2.5], [1.5, -0.5, 1.5, 1.5]]], [T1R, [[-0.5, -0.5, 2, 3.5], [1.5, 1, 1.5, 2]]]],
  [[T3R, [[-3, -3, 2, 2.5], [-3, -0.5, 3.5, 3.5]]], [T1R, [[-1, -3, 1.5, 2.5]]], [T2R, [[0.5, -3, 2.5, 3], [0.5, 0, 2.5, 3]]]],
];
const VARIANTS = [
  { row: "Design Studio", ask: "Alternatives to the storey landing on a block.", c: "#D97757", items: [
    { n: "S1 as proposed", d: "A storey lands on the building.", f: (c, a) => BLOCKS.studio(c, a) },
    { n: "S2 modules", d: "Two prefab modules land in turn on a three-storey house.", f: (c, a) =>
      [0, 1.15, 2.3].map((z) => box(-3, -3, z, 6, 6, 1, BASE)).join("") + bx(-3, -3, 3.45, 3, 6, 1.3, c, a, "a-land", 0) + bx(0, -3, 3.45, 3, 6, 1.3, mixc(c, 75, "#ECE9E1"), a, "a-land", 0.45) },
    { n: "S3 apartments", d: "The new storey arrives as three apartments in their own colours.", f: (c, a) =>
      box(-3, -3, 0, 6, 6, 3.2, BASE) + bx(-3, -3, 3.2, 2, 6, 1.4, c, a, "a-land", 0) + bx(-1, -3, 3.2, 2, 6, 1.4, "#EBC9B7", a, "a-land", 0.25) + bx(1, -3, 3.2, 2, 6, 1.4, "#8FA36F", a, "a-land", 0.5) },
    { n: "S4 lived in", d: "A storey with a window band lands, so it reads as homes, not a block.", f: (c, a) =>
      box(-3, -3, 0, 6, 6, 3.2, BASE) + (a ? '<g class="a-land">' : "<g>") + box(-2.4, -2.4, 3.2, 4.8, 4.8, 1.8, c) +
      [-1.9, -0.3, 1.3].map((x) => box(x, 2.4, 3.75, 0.9, 0.08, 0.8, "#2A2926")).join("") + [-1.9, -0.3, 1.3].map((y) => box(2.4, y, 3.75, 0.08, 0.9, 0.8, "#2A2926")).join("") + "</g>" },
    { pick: true, n: "S5 three floors assemble", d: "Three storeys land one after another, each divided into L-shaped and straight apartments in their type colours.", f: (c, a) =>
      box(-3, -3, 0, 6, 6, 0.5, BASE) + FLOORS.map((fl, i) => floorOf(fl, 0.5 + i * 1.32, 1.1, a, "a-land", r2(i * 0.5))).join("") },
  ] },
  { row: "Layout Generator", ask: "Two-dimensional, a single floor.", c: "#6A9BCC", items: [
    { pick: true, n: "L1 one floor, rooms appear", d: "One floor plate; room by room, each room's floor and its walls land together, in one movement.", f: (c, a) => {
      // One animation where the room rectangles and the walls work together. Walls 0.3 thick, split
      // into pieces that do not overlap, each piece belonging to the room it encloses first; a room's floor and its pieces
      // share one animation (a-build) and one delay, drawn back to front as floorOf does
      const t = 0.3, wh = 1, z = 0.4, wc = "#E3DACC";
      const rooms = [[-2.7, -2.7, 3.05, 2.85, c], [0.65, -2.7, 2.05, 2.85, mixc(c, 55, "#ECE9E1")], [-2.7, 0.45, 1.65, 2.25, mixc(c, 50, "#2A2926")], [-0.75, 0.45, 3.45, 2.25, mixc(c, 30, "#ECE9E1")]];
      const walls = [
        [0, -3, -3, t, 3.15], [0, -2.7, -3, 3.05, t], [0, 0.35, -2.7, t, 2.85], [0, -2.7, 0.15, 3.35, t],
        [1, 0.35, -3, 2.65, t], [1, 2.7, -2.7, t, 3.15], [1, 0.65, 0.15, 2.05, t],
        [2, -3, 0.15, t, 2.85], [2, -1.05, 0.45, t, 2.25], [2, -2.7, 2.7, 1.95, t],
        [3, -0.75, 2.7, 3.45, t], [3, 2.7, 0.45, t, 2.55],
      ];
      const dl = (r) => r2(r * 0.45);
      const parts = [...rooms.map(([x, y, w, d, col], r) => ({ x, y, w, d, h: 0.06, col, r, floor: true })), ...walls.map(([r, x, y, w, d]) => ({ x, y, w, d, h: wh, col: wc, r, floor: false }))];
      const behind = (A, B) => A.x + A.w <= B.x + 1e-6 || A.y + A.d <= B.y + 1e-6;
      const order = [], left = parts.filter((p) => !p.floor);
      while (left.length) { const i = left.findIndex((A) => !left.some((B) => B !== A && behind(B, A))); order.push(left.splice(i < 0 ? 0 : i, 1)[0]); }
      const draw = (p) => bx(p.x, p.y, z, p.w, p.d, p.h, p.col, a, "a-build", dl(p.r));
      return box(-3, -3, 0, 6, 6, z, BASE) + parts.filter((p) => p.floor).map(draw).join("") + order.map(draw).join("");
    } },
    { n: "L2 plan from above", d: "The same floor seen flat: walls draw, rooms fill in sequence.", flat: true, f: (c, a) => {
      const R = [[5, 5, 18, 17, c], [23, 5, 14, 17, mixc(c, 55, "#ECE9E1")], [5, 22, 12, 15, mixc(c, 50, "#2A2926")], [17, 22, 20, 15, mixc(c, 30, "#ECE9E1")]];
      return R.map(([x, y, w, h, col], i) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col}"${a ? ` class="a-fade" style="animation-delay:${i * 0.35}s"` : ""}/>`).join("") +
        `<path d="M5 5H37V37H5ZM23 5V22M5 22H37M17 22V37" stroke="#ECE9E1" stroke-width="1.8" fill="none" stroke-linejoin="miter"${a ? ' pathLength="100" class="a-draw"' : ""}/>`;
    } },
  ] },
  { row: "Furnisher", ask: "Simple, recognisable furniture.", c: "#CF9F52", items: [
    { pick: true, n: "F1 bedroom", d: "Bed, bedside table and wardrobe drop into a corner room.", f: (c, a) => {
      const dk = mixc(c, 55, "#2A2926");
      return box(-3, -3, 0, 6, 6, 0.5, BASE) + box(-3, -3, 0.5, 0.3, 6, 1.8, WALL) + box(-2.7, -3, 0.5, 5.7, 0.3, 1.8, WALL) +
        (a ? '<g class="a-drop" style="animation-delay:0s">' : "<g>") + box(-2.5, -2.5, 0.5, 2.4, 3.3, 0.6, c) + box(-2.4, -2.5, 1.1, 2.2, 0.7, 0.3, "#ECE9E1") + "</g>" +
        bx(0.2, -2.6, 0.5, 0.8, 0.8, 0.7, dk, a, "a-drop", 0.3) + bx(1.5, -2.65, 0.5, 1.4, 0.75, 1.8, dk, a, "a-drop", 0.6);
    } },
    { n: "F2 living and dining", d: "Sofa against the wall, a table with four chairs.", f: (c, a) => {
      const dk = mixc(c, 55, "#2A2926"), ch = mixc(c, 70, "#ECE9E1");
      return box(-3, -3, 0, 6, 6, 0.5, BASE) + box(-3, -3, 0.5, 0.3, 6, 1.8, WALL) + box(-2.7, -3, 0.5, 5.7, 0.3, 1.8, WALL) +
        (a ? '<g class="a-drop">' : "<g>") + box(-2.7, -2, 0.5, 1.1, 3.8, 0.45, c) + box(-2.7, -2, 0.95, 0.35, 3.8, 0.55, c) + "</g>" +
        bx(1.2, -1.3, 0.5, 0.6, 0.6, 0.5, ch, a, "a-drop", 0.3) + bx(-0.2, 0.2, 0.5, 0.6, 0.6, 0.5, ch, a, "a-drop", 0.35) +
        (a ? '<g class="a-drop" style="animation-delay:.5s">' : "<g>") + box(1.35, 0.35, 0.5, 0.3, 0.3, 0.7, dk) + box(0.6, -0.4, 1.2, 1.8, 1.8, 0.18, c) + "</g>" +
        bx(2.6, 0.2, 0.5, 0.6, 0.6, 0.5, ch, a, "a-drop", 0.65) + bx(1.2, 1.7, 0.5, 0.6, 0.6, 0.5, ch, a, "a-drop", 0.7);
    } },
  ] },
  { row: "Structure Check", ask: "Not a table: a structure that carries load.", c: "#E3DACC", items: [
    { pick: true, n: "T1 slab on two walls", d: "A CLT slab spans between wall panels; the utilisation glows hottest at midspan.", f: (c, a) =>
      box(-3, -3, 0, 0.5, 6, 2.4, BASE) + box(2.5, -3, 0, 0.5, 6, 2.4, BASE) +
      [0, 1, 2, 3, 4, 5].map((i) => { const v = 1 - Math.abs(i - 2.5) / 2.5; return bx(-3 + i, -3, 2.4, 1, 6, 0.6, heat(v), a, "a-heat", r2(Math.abs(i - 2.5) * 0.18)); }).join("") + arrow(0, 0, 3.1, 2.6, a) },
    { n: "T2 load path", d: "Three storeys of wall panels and slabs; the load runs down and the lowest walls glow most.", f: (c, a) =>
      [0, 1.3, 2.6].map((z, k) => { const v = 1 - k / 2, dl = r2((2 - k) * 0.3); return bx(-3, -3, z, 0.4, 6, 1, heat(v), a, "a-heat", dl) + bx(2.6, -3, z, 0.4, 6, 1, heat(v), a, "a-heat", dl) + box(-3, -3, z + 1, 6, 6, 0.3, BASE); }).join("") + arrow(0, 0, 3.95, 2.2, a) },
    { n: "T3 beam on two supports", d: "A glulam beam in segments, coloured by bending, under a point load.", f: (c, a) =>
      box(-3.2, -0.4, 0, 0.8, 0.8, 2.2, BASE) + box(2.4, -0.4, 0, 0.8, 0.8, 2.2, BASE) +
      [0, 1, 2, 3, 4, 5, 6].map((i) => { const v = 1 - Math.abs(i - 3) / 3; return bx(-3.5 + i, -0.5, 2.2, 1, 1, 0.9, heat(v), a, "a-heat", r2(Math.abs(i - 3) * 0.15)); }).join("") + arrow(0, 0, 3.1, 3, a) },
  ] },
];
const vSvg = (it, c, anim) => `<svg viewBox="0 0 42 42" class="g">${it.f(c, anim)}</svg>`;
function variantsBoard() {
  const rows = VARIANTS.map((r) => `<div class="vr"><div class="vl"><b>${r.row}</b><span>${r.ask}</span></div><div class="vi">${r.items.map((it) =>
    `<div class="v${it.pick ? " pick" : ""}"><div class="tile">${vSvg(it, r.c, true)}</div><b>${it.n}${it.pick ? ' <em class="chosen">chosen</em>' : ""}</b><span>${it.d}</span><div class="vs">${[48, 32, 24, 16].map((px) => vSvg(it, r.c, false).replace('class="g"', `class="g" width="${px}" height="${px}"`)).join("")}</div></div>`).join("")}</div></div>`).join("");
  return `<div class="b"><div><h1>Glyphs B, second round</h1><p class="sub">Direction B kept. For each comment the alternatives side by side, animated large and still at 48, 32, 24 and 16 px. Pick one per row, or say what to combine.</p></div>${rows}</div>`;
}

// ---------- C: the initial drawn as a plan ----------
const LETTERS = {
  D: ["111.", "1..1", "1..1", "1..1", "111."], A: [".11.", "1..1", "1111", "1..1", "1..1"], M: ["1...1", "11.11", "1.1.1", "1...1", "1...1"],
  L: ["1...", "1...", "1...", "1...", "1111"], F: ["1111", "1...", "111.", "1...", "1..."], S: [".111", "1...", ".11.", "...1", "111."],
};
function planSvg(t, anim) {
  const m = LETTERS[t.L], h = m.length, w = m[0].length, cs = 7, ox = (42 - w * cs) / 2, oy = (42 - h * cs) / 2;
  const on = (i, j) => i >= 0 && j >= 0 && i < h && j < w && m[i][j] === "1";
  let rooms = "", walls = "", inner = "";
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (on(i, j)) {
    const x = ox + j * cs, y = oy + i * cs;
    rooms += `<rect x="${x}" y="${y}" width="${cs}" height="${cs}"/>`;
    const seg = (x1, y1, x2, y2) => `M${r2(x1)} ${r2(y1)}L${r2(x2)} ${r2(y2)}`;
    if (!on(i - 1, j)) walls += seg(x, y, x + cs, y); else inner += seg(x, y, x + cs, y);
    if (!on(i + 1, j)) walls += seg(x, y + cs, x + cs, y + cs);
    if (!on(i, j - 1)) walls += seg(x, y, x, y + cs); else inner += seg(x, y + 1.5, x, y + cs - 1.5);
    if (!on(i, j + 1)) walls += seg(x + cs, y, x + cs, y + cs);
  }
  return `<svg viewBox="0 0 42 42" class="g"><g fill="${t.c}"${anim ? ' class="a-fill"' : ""}>${rooms}</g><path d="${inner}" stroke="#1E1D1A" stroke-width=".5" fill="none" opacity=".55"/><path d="${walls}" stroke="#ECE9E1" stroke-width="1.6" stroke-linecap="square" fill="none"${anim ? ' pathLength="100" class="a-draw"' : ""}/></svg>`;
}

const CSS = `
body{margin:0;background:#151412}
.b{width:1440px;box-sizing:border-box;padding:36px;background:#1E1D1A;color:#ECE9E1;font-family:Inter,'Segoe UI',sans-serif;display:flex;flex-direction:column;gap:28px}
.b h1{margin:0;font-weight:600;font-size:30px;letter-spacing:-.02em}
.b .sub{margin:6px 0 0;font-size:15px;line-height:1.5;color:#A39F95;max-width:900px}
.cap{font:500 11px 'JetBrains Mono',monospace;letter-spacing:.1em;text-transform:uppercase;color:#A39F95}
.big{display:grid;grid-template-columns:repeat(6, minmax(0, 1fr));gap:16px}
.big .t{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
.big .t .tile{width:100%;aspect-ratio:1;border-radius:20px;background:#262522;display:grid;place-items:center}
.big .t .tile svg{width:78%;height:78%}
.big .t b{font-size:15px;font-weight:600}
.sizes{display:grid;grid-template-columns:repeat(6, minmax(0, 1fr));gap:16px}
.sizes .s{display:flex;align-items:flex-end;gap:14px}
.sizes svg{display:block}
.ctx{display:grid;grid-template-columns:minmax(0, 1.4fr) minmax(0, 1fr);gap:20px}
.hdr{height:64px;background:#F4F1EA;color:#141413;border-radius:10px;display:flex;align-items:center;gap:12px;padding:0 18px}
.hdr svg{width:30px;height:30px}
.hdr .nm{font-weight:600;font-size:15px}
.hdr .ln{font:400 11px 'JetBrains Mono',monospace;color:#6f6c63}
.lt{display:grid;grid-template-columns:repeat(3, minmax(0, 1fr));gap:10px}
.lt .c{background:#262522;border:1px solid rgba(236,233,225,.12);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:8px}
.lt .c svg{width:56px;height:56px}
.lt .c b{font-size:13.5px;font-weight:600}
.lt .c span{font-size:12px;color:#A39F95;line-height:1.4}
.note{font-size:14px;line-height:1.55;color:#D9D5CB;max-width:1100px}
.hdr .g path[stroke="#ECE9E1"]{stroke:#141413}
.light .g rect[fill^="rgba(236"]{fill:rgba(20,20,19,.06)}
.a-drop{animation:drop 3.6s cubic-bezier(.3,1.4,.5,1) infinite both}
@keyframes drop{0%,8%{transform:translateY(-14px);opacity:0}24%,88%{transform:none;opacity:1}100%{opacity:0}}
.a-scan{animation:scan 2.4s ease-in-out infinite both}
@keyframes scan{0%,100%{opacity:1}50%{opacity:.25}}
.a-swap{animation:swap 3.2s ease-in-out infinite both;transform-box:fill-box;transform-origin:center}
@keyframes swap{0%,60%,100%{transform:none}30%{transform:scale(.55) rotate(90deg)}}
.a-grow{animation:grow 3.6s ease-out infinite both;transform-box:fill-box;transform-origin:center}
@keyframes grow{0%{transform:scale(0)}18%,90%{transform:none}100%{transform:scale(0)}}
.a-load{animation:load 1.8s ease-in-out infinite both}
@keyframes load{0%,100%{filter:none}40%{filter:brightness(1.6) saturate(1.3)}}
.a-land{animation:land 3.4s cubic-bezier(.3,1.3,.5,1) infinite both}
@keyframes land{0%,6%{transform:translateY(-12px);opacity:0}26%,86%{transform:none;opacity:1}100%{opacity:0}}
.a-slide{animation:slide 3.4s ease-in-out infinite both}
@keyframes slide{0%,15%,85%,100%{transform:none}40%,60%{transform:translate(7px,4px)}}
.a-part{animation:part 3.4s ease-in-out infinite both}
@keyframes part{0%,15%,85%,100%{transform:none}45%,60%{transform:translateY(-3px)}}
.a-build{animation:build 4.2s cubic-bezier(.3,1.25,.5,1) infinite both}
@keyframes build{0%,4%{transform:translateY(-10px);opacity:0}20%,84%{transform:none;opacity:1}96%,100%{transform:none;opacity:0}}
.a-rise{animation:rise 3.4s ease-out infinite both;transform-box:fill-box;transform-origin:bottom}
@keyframes rise{0%{transform:scaleY(0)}25%,88%{transform:none}100%{transform:scaleY(0)}}
.a-pulse{animation:load 1.8s ease-in-out infinite both}
.a-draw{stroke-dasharray:100;animation:draw 4s ease-in-out infinite both}
@keyframes draw{0%{stroke-dashoffset:100}35%,90%{stroke-dashoffset:0}100%{stroke-dashoffset:0;opacity:0}}
.a-fill{animation:fill 4s ease-in-out infinite both}
@keyframes fill{0%,25%{opacity:0}50%,90%{opacity:1}100%{opacity:0}}
.a-fade{animation:fade 3.6s ease-in-out infinite both}
@keyframes fade{0%{opacity:0}22%,88%{opacity:1}100%{opacity:0}}
.a-heat{animation:heat 2.4s ease-in-out infinite both}
@keyframes heat{0%,100%{filter:none}35%{filter:brightness(1.22) saturate(1.5)}}
.a-push{animation:push 1.8s ease-in-out infinite both}
@keyframes push{0%,100%{transform:translateY(-2px)}50%{transform:translateY(1px)}}
.vr{display:grid;grid-template-columns:200px minmax(0,1fr);gap:24px;padding-top:22px;border-top:1px solid rgba(236,233,225,.12)}
.vl{display:flex;flex-direction:column;gap:6px}.vl b{font-size:17px;font-weight:600}.vl span{font-size:13px;color:#A39F95;line-height:1.45}
.vi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}
.v{display:flex;flex-direction:column;gap:7px}
.v .tile{width:100%;aspect-ratio:1.25;border-radius:18px;background:#262522;display:grid;place-items:center}
.v .tile svg{height:84%;width:auto}
.v b{font-size:14px;font-weight:600}.v span{font-size:12.5px;color:#A39F95;line-height:1.4;min-height:35px}
.v.pick .tile{box-shadow:inset 0 0 0 2px #D97757}
.chosen{font:600 10.5px 'JetBrains Mono',monospace;font-style:normal;letter-spacing:.06em;text-transform:uppercase;color:#1E1D1A;background:#D97757;border-radius:999px;padding:2px 7px;margin-left:6px;vertical-align:1px}
.vs{display:flex;align-items:flex-end;gap:12px;margin-top:4px}
@media (prefers-reduced-motion:reduce){[class^="a-"]{animation:none!important}}
`;
// used as a module by glyph-src.cjs (the package's glyphs): stop here
module.exports = { VARIANTS, BLOCKS, box, floorOf, BASE, TOOLS, CSS };
if (require.main !== module) return;
const DIRS = [
  { file: "GlyphsCells.dc.html", title: "Glyphs A: cells on the plan grid", fn: cellsSvg,
    sub: "Each tool is a 4 x 4 field of plan-grid cells in its own colour, and moves the way the tool works: a storey lands on the roof, the archive scans its rows, the mix regroups, the layout grows room by room, furniture drops in, a load runs down the columns.",
    note: "Why it stands out: six colours, one shape family, readable as pixels at 16 px and as a moving pattern on a 2 m screen. Risk: abstract, the meaning comes from the motion and the colour more than from the still shape." },
  { file: "GlyphsBlocks.dc.html", title: "Glyphs B: timber blocks", fn: blocksSvg,
    sub: "Each tool is a small isometric piece of CLT doing its job: a block lands on a building, a floor plate slides out of the archive, a plate parts into apartments, walls rise, furniture drops onto a plate, a slab on four posts takes a load.",
    note: "Why it stands out: three-dimensional among flat interfaces, and it speaks timber and building at once. Risk: at 16 px the pieces merge into one shape; it needs a simpler small version." },
  { file: "GlyphsPlans.dc.html", title: "Glyphs C: the initial as a plan", fn: planSvg,
    sub: "Each tool's initial is drawn as a floor plan: D, A, M, L, F, S as rooms behind walls. The walls draw themselves, then the rooms fill with the tool's colour.",
    note: "Why it stands out: the letter is read at once at any size, and the plan says what the project is about. Risk: letters lean on the English names (D for Design Studio), and two tools could one day share an initial." },
];
const B2H = 2440; // measured content 2404
const order = [];
for (const d of DIRS) {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${d.title}</title><script src="./support.js"></script></head><body>
<x-dc>
<helmet><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap"><style>${CSS}</style></helmet>
<div class="b">
<div><h1>${d.title}</h1><p class="sub">${d.sub}</p></div>
<div class="big">${TOOLS.map((t) => `<div class="t"><div class="tile">${d.fn(t, true)}</div><b>${t.name}</b></div>`).join("")}</div>
<div class="ds-c"><span class="cap">64, 32, 24, 16 px, still</span></div>
<div class="sizes">${TOOLS.map((t) => `<div class="s">${[64, 32, 24, 16].map((px) => d.fn(t, false).replace('class="g"', `class="g" width="${px}" height="${px}"`)).join("")}</div>`).join("")}</div>
<span class="cap">In use: the header, and the central app's tiles</span>
<div class="ctx"><div style="display:flex;flex-direction:column;gap:10px">${TOOLS.slice(0, 3).map((t) => `<div class="hdr">${d.fn(t, true)}<span class="nm">${t.name}</span><span class="ln">${t.line}</span></div>`).join("")}</div>
<div class="lt">${TOOLS.map((t) => `<div class="c">${d.fn(t, true)}<b>${t.name}</b><span>${t.line}</span></div>`).join("")}</div></div>
<p class="note">${d.note}</p>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1440,"height":1180}}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
`;
  fs.writeFileSync(path.join(OUT, d.file), html); order.push(d.file);
}
{
  const f = "GlyphsBlocks2.dc.html", title = "Glyphs B, second round";
  fs.writeFileSync(path.join(OUT, f), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title><script src="./support.js"></script></head><body>
<x-dc>
<helmet><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap"><style>${CSS}</style></helmet>
${variantsBoard()}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1440,"height":${B2H}}}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
`);
  order.push(f); DIRS.push({ file: f, title, h: B2H });
}
// append a row to canvas.json
const cp = path.join(OUT, "canvas.json"), c = JSON.parse(fs.readFileSync(cp, "utf8"));
const maxY = Math.max(...Object.values(c.boards).map((b) => b.y + b.h));
const y = maxY + 330; let x = 0;
c.notes.t6 = { x: 0, y: y - 110, text: "7  App glyphs: the proposals", kind: "title1", maxW: 4400 };
for (const f of order) { const d = DIRS.find((d) => d.file === f); c.boards[f] = { x, y, w: 1440, h: d.h || 1180, title: d.title }; c.order.push(f); x += 1520; }
fs.writeFileSync(cp, JSON.stringify(c));
console.log("glyph boards", order.length);
