/** @jsxRuntime automatic */
// The drawings of the Design Studio's How it works page (2026-12-14): every one drawn from the same example (howExample.ts,
// a rooftop extension of four storeys from a studio test project), in metres on the studio's 0.625 m grid, with the plan
// colours of ui (plan.css variables, so both themes work). Each figure is an svg of its own frame: a canvas with the grid,
// the drawing, a scale bar and, where it needs one, a legend. Sources of every number: apps/studio/HOW.md.
import type { ReactNode } from "react";
import { MEASURE_RAMP, labelPoint, roomGroup, utilColour } from "@spatialtimber/ui";
import { EXAMPLE as E } from "./howExample";

type XY = readonly [number, number];
const BW = 35.625, BH = 10, CELL = 0.625;
const T = { font: "600 11px var(--st-sans)", fill: "var(--st-ink)" } as const;
const S = { font: "500 10px var(--st-sans)", fill: "var(--st-gray)" } as const;

/** A canvas: the grid in cells of `cell` px with a stronger line every 4 cells, the drawing, a scale bar of `bar` metres. */
export function Canvas({ w, h, label, cell, k, bar = 5, legend, children }: { w: number; h: number; label: string; cell?: number; k: number; bar?: number; legend?: ReactNode; children: ReactNode }) {
  const c = cell ?? CELL * k, id = `hx-${w}-${h}-${Math.round(c * 100)}`;
  const bx = 14, by = h - 22, bl = bar * k;
  return (
    <svg className="st-hx" role="img" aria-label={label} viewBox={`0 0 ${w} ${h}`} width="100%" style={{ maxWidth: w * 1.6, display: "block", background: "var(--st-canvas)", border: "1px solid var(--st-line)" }}>
      <defs>
        <pattern id={id} width={c * 4} height={c * 4} patternUnits="userSpaceOnUse">
          {[1, 2, 3].map((i) => <path key={i} d={`M${c * i} 0V${c * 4}M0 ${c * i}H${c * 4}`} stroke="var(--st-grid-minor)" strokeWidth={0.5} />)}
          <path d={`M0 0V${c * 4}M0 0H${c * 4}`} stroke="var(--st-grid-major)" strokeWidth={0.6} />
        </pattern>
      </defs>
      <rect width={w} height={h} fill={`url(#${id})`} />
      {children}
      {bar > 0 ? <g>
        <path d={`M${bx} ${by - 4}V${by}H${bx + bl}V${by - 4}`} fill="none" stroke="var(--st-ink-2)" strokeWidth={0.8} />
        <text x={bx} y={by + 12} style={S}>0</text>
        <text x={bx + bl} y={by + 12} textAnchor="middle" style={S}>{bar} m</text>
      </g> : null}
      {legend}
    </svg>
  );
}

/** Metres to px: `k` px a metre, the drawing's corner at (ox, oy), y up. */
const frame = (k: number, ox: number, oy: number, hm = BH) => ({ x: (x: number) => ox + x * k, y: (y: number) => oy + (hm - y) * k, k });
type F = ReturnType<typeof frame>;
const pts = (f: F, ring: readonly XY[]) => ring.map(([x, y]) => `${f.x(x).toFixed(1)},${f.y(y).toFixed(1)}`).join(" ");
const typeFill = (t: string) => `var(--st-type-${t})`;

function Outline({ f, weight = 2.4 }: { f: F; weight?: number }) {
  return <polygon points={pts(f, E.outline)} fill="none" stroke="var(--st-ink)" strokeWidth={weight} strokeLinejoin="miter" />;
}
function Cores({ f }: { f: F }) {
  return <>{E.cores.map((c, i) => {
    const [x0, y0] = c[0], [x1, y1] = c[2];
    return (
      <g key={i}>
        <polygon points={pts(f, c)} fill="var(--st-plan-core)" stroke="var(--st-ink)" strokeWidth={1} />
        {Array.from({ length: 7 }, (_, j) => { const x = x0 + ((x1 - x0) * (j + 0.5)) / 7; return <path key={j} d={`M${f.x(x)} ${f.y(y0 + 0.4)}V${f.y(y1 - 2.6)}`} stroke="var(--st-ink-2)" strokeWidth={0.5} />; })}
      </g>
    );
  })}</>;
}
function Supports({ f, r = 2.2 }: { f: F; r?: number }) {
  return <>{E.supports.map(([x, y], i) => <circle key={i} cx={f.x(x)} cy={f.y(y)} r={r} fill="var(--st-clay-dark)" />)}</>;
}
const legendRow = (x: number, y: number, items: { fill: string; text: string; hollow?: boolean }[]) => (
  <g>{items.map((it, i) => (
    <g key={it.text} transform={`translate(${x + i * 124} ${y})`}>
      <rect width={10} height={10} fill={it.fill} stroke={it.hollow ? "var(--st-ink)" : "none"} strokeWidth={0.8} />
      <text x={14} y={9} style={S}>{it.text}</text>
    </g>
  ))}</g>
);

// ---- 1 Site: the existing block and the storeys on top ---------------------------------------------------------------
/** The existing building in section and the timber storeys on its roof; beside it the roof seen from above with the
 *  extension's outline set back to the first grid line. */
export function FigSite() {
  const k = 3.2, ox = 18, ground = 172, sh = 2.8; // the storey height: 2.8 m, the default (building/model.ts)
  const top = ground - E.roofHeight * k, L = BW * k;
  const rf = frame(4.6, 250, 70);
  return (
    <Canvas w={420} h={200} k={3.2} cell={CELL * 3.2 * 2} bar={10} label="The existing apartment block in section with four timber storeys on its roof, and the roof from above with the new outline">
      <path d={`M8 ${ground}H232`} stroke="var(--st-ink)" strokeWidth={1.2} />
      <rect x={ox} y={top} width={L} height={E.roofHeight * k} fill="var(--st-plan-other)" stroke="var(--st-ink-2)" strokeWidth={1} />
      {Array.from({ length: 6 }, (_, r) => Array.from({ length: 9 }, (_, c) => <rect key={`${r}-${c}`} x={ox + 6 + c * 12.4} y={top + 6 + r * 10.4} width={6} height={5} fill="var(--st-canvas)" />))}
      {Array.from({ length: E.storeys }, (_, i) => <rect key={i} x={ox} y={top - (i + 1) * sh * k} width={L} height={sh * k} fill="color-mix(in srgb, var(--st-clay) 16%, var(--st-canvas))" stroke="var(--st-clay-dark)" strokeWidth={1.2} />)}
      <text x={ox + L + 6} y={top - 2 * sh * k + 3} style={T}>4 new storeys</text>
      <text x={ox + L + 6} y={top - 2 * sh * k + 15} style={S}>timber</text>
      <text x={ox + L + 6} y={top + 30} style={T}>existing block</text>
      <text x={ox + L + 6} y={top + 42} style={S}>base at {E.roofHeight.toFixed(1)} m</text>
      <polygon points={pts(rf, E.roof)} fill="var(--st-plan-other)" stroke="var(--st-ink-2)" strokeWidth={1} />
      <polygon points={pts(rf, E.outline)} fill="none" stroke="var(--st-clay-dark)" strokeWidth={1.6} />
      <text x={rf.x(0)} y={rf.y(BH) - 8} style={S}>the roof from above</text>
      <g transform={`translate(${rf.x(BW) - 6} ${rf.y(0) + 22}) rotate(${-E.northDeg})`}>
        <path d="M0 -9L4 5L0 2L-4 5Z" fill="var(--st-ink)" /><text y={-12} textAnchor="middle" style={S}>N</text>
      </g>
    </Canvas>
  );
}

// ---- 2 Building: outline, cores, supports ----------------------------------------------------------------------------
export function FigBuilding({ k = 10 }: { k?: number } = {}) {
  const f = frame(k, 22, 30);
  return (
    <Canvas w={400} h={168} k={k} label="The building: a 35.6 by 10 metre outline on the 0.625 metre grid, two stair cores on the long side, eighteen supports">
      <polygon points={pts(f, E.outline)} fill="var(--st-canvas)" stroke="none" />
      <Cores f={f} />
      <Outline f={f} />
      <Supports f={f} />
      <path d={`M${f.x(0)} ${f.y(BH) - 12}H${f.x(BW)}`} stroke="var(--st-ink-2)" strokeWidth={0.7} />
      <text x={f.x(BW / 2)} y={f.y(BH) - 16} textAnchor="middle" style={S}>35.625 m · 57 grid cells</text>
      <text x={f.x(BW) + 4} y={f.y(BH / 2) + 4} style={S}>10</text><text x={f.x(BW) + 4} y={f.y(BH / 2) + 15} style={S}>m</text>
      <text x={f.x(E.cores[0][0][0]) + 2} y={f.y(0) + 13} style={S}>stair core</text>
      {legendRow(240, 150, [{ fill: "var(--st-clay-dark)", text: "support" }])}
    </Canvas>
  );
}

// ---- 3 Mix: shares and sizes ------------------------------------------------------------------------------------------
export function FigMix() {
  const x0 = 20, W = 360, y = 46;
  let acc = 0;
  return (
    <Canvas w={400} h={196} k={10} bar={0} label="The apartment mix: shares of one- to five-room apartments and the size range of each">
      <text x={x0} y={30} style={T}>Share of the apartments</text>
      {E.types.map((t) => {
        const x = x0 + (acc / 100) * W, w = (t.share / 100) * W; acc += t.share;
        return (
          <g key={t.name}>
            <rect x={x} y={y} width={w - 2} height={26} fill={typeFill(t.name)} />
            <text x={x + 6} y={y + 17} style={T}>{t.name}</text>
            <text x={x + 6} y={y + 42} style={S}>{t.share} %</text>
          </g>
        );
      })}
      <text x={x0} y={y + 72} style={T}>Size of each, m²</text>
      {E.types.map((t, i) => {
        const s = (a: number) => x0 + ((a - 20) / 100) * W, yy = y + 80 + i * 9;
        return (
          <g key={t.name}>
            <path d={`M${s(t.min)} ${yy + 4}H${s(t.max)}`} stroke={typeFill(t.name)} strokeWidth={6} />
            <circle cx={s(t.target)} cy={yy + 4} r={3.2} fill="var(--st-ink)" />
          </g>
        );
      })}
      {[20, 40, 60, 80, 100, 120].map((a) => <text key={a} x={x0 + ((a - 20) / 100) * W} y={y + 136} textAnchor="middle" style={S}>{a}</text>)}
      <text x={380} y={y + 72} textAnchor="end" style={S}>bar: smallest to largest · dot: target</text>
    </Canvas>
  );
}

// ---- 4 Floors: the four storeys cut into apartments ------------------------------------------------------------------
export function FloorPlan({ f, storey, label = true }: { f: F; storey: number; label?: boolean }) {
  return (
    <g>
      {E.floors[storey].map((u) => (
        <g key={u.id}>
          <polygon points={pts(f, u.ring)} fill={typeFill(u.type)} fillOpacity={0.55} stroke="var(--st-ink)" strokeWidth={0.8} />
          {label ? <text x={f.x(labelPoint(u.ring.map((p) => [p[0], p[1]]))[0])} y={f.y(labelPoint(u.ring.map((p) => [p[0], p[1]]))[1]) + 4} textAnchor="middle" style={{ ...T, font: `600 ${Math.max(8, f.k)}px var(--st-sans)` }}>{u.type}</text> : null}
        </g>
      ))}
      <Cores f={f} />
      <Outline f={f} weight={f.k / 5} />
    </g>
  );
}
export function FigFloors() {
  const k = 5.2;
  const at = [[16, 26], [212, 26], [16, 100], [212, 100]] as const;
  return (
    <Canvas w={420} h={186} k={k} bar={10} label="The four storeys, each cut into apartments of the mix: four, five, three and five apartments">
      {at.map(([x, y], s) => (
        <g key={s}>
          <text x={x} y={y - 6} style={S}>Storey {s + 1} · {E.floors[s].length} apartments</text>
          <FloorPlan f={frame(k, x, y)} storey={s} />
        </g>
      ))}
    </Canvas>
  );
}

// ---- 5 Apartments: the interiors on one storey ------------------------------------------------------------------------
const SOURCE_FILL: Record<string, string> = { archive: "var(--st-plan-living)", stretched: "var(--st-plan-kitchen)", generated: "var(--st-plan-bedroom)", none: "var(--st-canvas)" };
const SOURCE_TEXT: Record<string, string> = { archive: "from the archive", stretched: "archive, stretched", generated: "drawn by the model", none: "empty" };
function InteriorWalls({ f }: { f: F }) {
  return <>{E.walls.filter((w) => !w[5]).map((w, i) => <path key={i} d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke="var(--st-ink)" strokeWidth={1.1} />)}</>;
}
export function FigInteriors() {
  const f = frame(10, 22, 34);
  const used = [...new Set(E.floors[E.storey].map((u) => E.sources[u.id]?.source ?? "none"))];
  return (
    <Canvas w={400} h={178} k={10} label="Storey 2 with the interior of every apartment: three from the archive, two drawn by the layout model"
      legend={legendRow(150, 160, used.map((s) => ({ fill: SOURCE_FILL[s], text: SOURCE_TEXT[s] })))}>
      {E.floors[E.storey].map((u) => {
        const src = E.sources[u.id];
        const cx = u.ring.reduce((s, p) => s + p[0], 0) / u.ring.length;
        return (
          <g key={u.id}>
            <polygon points={pts(f, u.ring)} fill={SOURCE_FILL[src?.source ?? "none"]} fillOpacity={0.7} />
            <text x={f.x(cx)} y={f.y(BH) - 8} textAnchor="middle" style={S}>{u.id}</text>
          </g>
        );
      })}
      <InteriorWalls f={f} />
      <Cores f={f} />
      <Outline f={f} />
    </Canvas>
  );
}

// ---- 5b One apartment close up ------------------------------------------------------------------------------------------
/** The zoomed apartment from its letter grid: rooms in their plan colours, walls where two rooms meet (not between rooms
 *  open to each other), doors as gaps, room names with their areas. */
export function FigApartment({ k = 19 }: { k?: number } = {}) {
  const Z = E.zoom, rows = Z.grid.length, cols = Z.grid[0].length, c = CELL * k, ox = 24, oy = 18;
  const at = (col: number, row: number) => [ox + col * c, oy + row * c] as const;
  const open = new Set(Z.open.map((o) => [...o.rooms].sort().join("")));
  const cells: ReactNode[] = [], walls: string[] = [];
  const ch = (r: number, q: number) => (r < 0 || r >= rows || q < 0 || q >= cols ? "#" : Z.grid[r][q]);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const L = ch(r, q); if (L === "#") continue;
    const [x, y] = at(q, r);
    cells.push(<rect key={`${r}-${q}`} x={x} y={y} width={c + 0.4} height={c + 0.4} fill={`var(--st-plan-${roomGroup(Z.legend[L as keyof typeof Z.legend])})`} />);
    const right = ch(r, q + 1), down = ch(r + 1, q);
    if (right !== L && !open.has([L, right].sort().join(""))) walls.push(`M${x + c} ${y}V${y + c}`);
    if (down !== L && !open.has([L, down].sort().join(""))) walls.push(`M${x} ${y + c}H${x + c}`);
    if (q === 0) walls.push(`M${x} ${y}V${y + c}`);
    if (r === 0) walls.push(`M${x} ${y}H${x + c}`);
    if (ch(r, q - 1) === "#" && q > 0) walls.push(`M${x} ${y}V${y + c}`);
    if (ch(r - 1, q) === "#" && r > 0) walls.push(`M${x} ${y}H${x + c}`);
  }
  // doors: [x, y] in grid units with y up; a half value is the middle of a cell side
  const doors = Z.doors.map((d) => { const x = ox + d.at[0] * c, y = oy + (rows - d.at[1]) * c; return Number.isInteger(d.at[0]) ? `M${x} ${y - c / 2 + 1}V${y + c / 2 - 1}` : `M${x - c / 2 + 1} ${y}H${x + c / 2 - 1}`; });
  const labels = Object.entries(Z.legend).map(([L, name]) => {
    let sx = 0, sy = 0, n = 0;
    Z.grid.forEach((row, r) => [...row].forEach((x, q) => { if (x === L) { sx += q + 0.5; sy += r + 0.5; n++; } }));
    const [x, y] = at(sx / n, sy / n);
    const low = Z.grid.filter((row) => row.includes(L)).length <= 2;   // a room two cells high: name and area on one line
    if (low) return <text key={L} x={x} y={y + 4} textAnchor="middle" style={{ ...T, font: "600 10px var(--st-sans)" }}>{name} <tspan style={S}>{Z.areas[L as keyof typeof Z.areas].toFixed(1)} m²</tspan></text>;
    return <g key={L}><text x={x} y={y} textAnchor="middle" style={{ ...T, font: "600 10px var(--st-sans)" }}>{name === "Living room" ? "Living" : name === "Open kitchen" ? "Kitchen" : name === "Bathroom" ? "Bath" : name}</text><text x={x} y={y + 11} textAnchor="middle" style={S}>{Z.areas[L as keyof typeof Z.areas].toFixed(1)} m²</text></g>;
  });
  return (
    <Canvas w={cols * c + 48} h={rows * c + 58} k={k} cell={c} bar={2.5} label={`Apartment ${Z.id} close up: rooms, walls and doors`}>
      {cells}
      <path d={walls.join("")} stroke="var(--st-ink)" strokeWidth={2} strokeLinecap="square" fill="none" />
      <path d={doors.join("")} stroke="var(--st-canvas)" strokeWidth={3.4} />
      {labels}
    </Canvas>
  );
}

// ---- 6 Walls: how hard each wall works ------------------------------------------------------------------------------
export function FigWalls({ k = 10 }: { k?: number } = {}) {
  const f = frame(k, 22, 30);
  const top = E.slab.reduce((m, c) => (c[2] > m[2] ? c : m));
  return (
    <Canvas w={400} h={178} k={k} label="Storey 2: the slab and the walls that carry coloured from oat (idle) to clay (near the limit), the walls that carry nothing drawn hollow"
      legend={<g>
        <defs><linearGradient id="hx-ramp">{MEASURE_RAMP.map((c, i) => <stop key={i} offset={`${(i / 9) * 100}%`} stopColor={c} />)}</linearGradient></defs>
        <rect x={250} y={150} width={120} height={6} fill="url(#hx-ramp)" />
        <text x={250} y={168} style={S}>0 idle</text><text x={370} y={168} textAnchor="end" style={S}>0.95 · limit 1.0</text>
        <rect x={150} y={150} width={14} height={6} fill="var(--st-canvas)" stroke="var(--st-ink)" strokeWidth={0.8} /><text x={168} y={157} style={S}>carries nothing</text>
      </g>}>
      {E.slab.map(([x, y, u], i) => <rect key={`s${i}`} x={f.x(x)} y={f.y(y + CELL)} width={CELL * k + 0.3} height={CELL * k + 0.3} fill={utilColour(u)} fillOpacity={0.85} />)}
      <Cores f={f} />
      {E.walls.filter((w) => w[4] < 0).map((w, i) => (
        <g key={`n${i}`}>
          <path d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke="var(--st-ink)" strokeWidth={3.4} />
          <path d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke="var(--st-canvas)" strokeWidth={1.8} />
        </g>
      ))}
      {E.walls.filter((w) => w[4] >= 0).map((w, i) => <path key={`c${i}`} d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke={utilColour(w[4])} strokeWidth={w[5] ? 4 : 3.4} strokeLinecap="square" />)}
      <polygon points={pts(f, E.outline)} fill="none" stroke="var(--st-ink-2)" strokeWidth={0.8} />   {/* the outline, so the building reads where its walls are idle */}
      <Supports f={f} r={1.8} />
      <path d={`M${f.x(top[0] + CELL / 2)} ${f.y(top[1] + CELL / 2)}L${f.x(top[0] + CELL / 2) + 18} ${f.y(BH) - 12}`} stroke="var(--st-ink-2)" strokeWidth={0.7} />
      <text x={f.x(top[0] + CELL / 2) + 20} y={f.y(BH) - 14} style={T}>{top[2].toFixed(2)}, the highest on this storey</text>
    </Canvas>
  );
}

// ---- the drawn inputs and outputs: 240 x 160, the canvas of ui's HowSketch ---------------------------------------
const IOK = 6.2, io = () => frame(IOK, 10, 48);
const sketch = (label: string, children: ReactNode) => (
  <svg role="img" aria-label={label} viewBox="0 0 240 160" width="100%" style={{ display: "block", background: "var(--st-canvas)", border: "1px solid var(--st-line)" }}>{children}</svg>
);
export const IO_PICTURES = {
  building: () => sketch("The building: outline, two stair cores, columns", <><Cores f={io()} /><Outline f={io()} weight={1.6} /><Supports f={io()} r={1.8} /><text x={10} y={130} style={S}>35.6 × 10 m · 4 storeys</text></>),
  mix: () => { let a = 0; return sketch("The mix: five apartment types and their shares", <>{E.types.map((t) => { const x = 10 + a * 2.2; a += t.share; return <g key={t.name}><rect x={x} y={56} width={t.share * 2.2 - 2} height={30} fill={typeFill(t.name)} /><text x={x + 3} y={100} style={S}>{t.name}</text></g>; })}<text x={10} y={130} style={S}>share and size of each type</text></>); },
  rules: () => sketch("The plan rules: a list of criteria", <>{["Rooms of the apartment type", "Minimum room areas and widths", "A window in every habitable room", "Doors 1.25 m, rooms off the hall", "Every piece of furniture fits"].map((t, i) => <g key={t} transform={`translate(14 ${30 + i * 22})`}><rect width={11} height={11} fill="none" stroke="var(--st-ink-2)" /><path d="M2 6L5 9L10 2" fill="none" stroke="var(--st-clay-dark)" strokeWidth={1.6} /><text x={18} y={10} style={S}>{t}</text></g>)}</>),
  floors: () => sketch("A storey cut into apartments of the mix", <><FloorPlan f={io()} storey={E.storey} /><text x={10} y={130} style={S}>storey 2 · 5 apartments</text></>),
  interiors: () => { const f = io(); return sketch("The storey with an interior in every apartment", <>{E.floors[E.storey].map((u) => <polygon key={u.id} points={pts(f, u.ring)} fill={SOURCE_FILL[E.sources[u.id]?.source ?? "none"]} fillOpacity={0.7} />)}<InteriorWalls f={f} /><Cores f={f} /><Outline f={f} weight={1.6} /><text x={10} y={130} style={S}>checked, furnished, measured</text></>); },
  walls: () => { const f = io(); return sketch("The walls and the slab coloured by how hard they work", <>{E.slab.map(([x, y, u], i) => <rect key={i} x={f.x(x)} y={f.y(y + CELL)} width={CELL * IOK + 0.2} height={CELL * IOK + 0.2} fill={utilColour(u)} />)}<Cores f={f} />{E.walls.filter((w) => w[4] < 0).map((w, i) => <path key={i} d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke="var(--st-ink)" strokeWidth={0.7} strokeDasharray="2 1.5" />)}{E.walls.filter((w) => w[4] >= 0).map((w, i) => <path key={i} d={`M${f.x(w[0])} ${f.y(w[1])}L${f.x(w[2])} ${f.y(w[3])}`} stroke={utilColour(w[4])} strokeWidth={2} />)}<text x={10} y={130} style={S}>utilisation · walls that need not carry</text></>); },
};
