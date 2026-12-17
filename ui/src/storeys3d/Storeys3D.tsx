// A building's storeys in 3D with their loads, shown beside the 2D plans. The data is PlanLoad's, the colours its ramp and over-capacity hatch, so 2D and 3D read alike: compact
// or exploded, one level in focus (the floor under the pointer in 2D) with the others faded, suggested walls as ghosts,
// orbit with a calm default view. The look is a matter of material settings (Look3D; the presets are the Structure
// Check's looks A to D). Renders on demand only; no network assets. A separate export (@spatialtimber/ui/storeys3d) so
// only the apps that use it compile three. The studio's site/Storeys3D.tsx was the reference, not imported.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Billboard, Html, Line, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { LoadSeg, LoadStorey } from "../planLoad";
import { LOAD_CELL_M, UTIL_OVER_HATCH } from "../planLoad";
import type { Pt } from "../planGeom";
import { getLang, say, useLang } from "../lang";
import { LOOKS_3D, STOREYS_3D, SUPPORT_3D, buildCore, buildLevel, extent, levelY, linear, wallBox } from "./model";
import type { Core3D, Level3D, Look3D, LookName, Tris } from "./model";

/** A suggested wall: to add (a translucent clay wall) or to take away (the wall outlined in clay, dashed), on one level,
 *  on several, or stacked on all (every level with walls above it). */
export type Hover3D = { level: number; kind: "wall" | "slab"; wall?: number; cell?: number; px: [number, number] };
export type Suggestion3D = { level: number | number[] | "all"; a: Pt; b: Pt; change: "add" | "remove"; strong?: boolean };

export type Storeys3DProps = {
  /** levels 0.. upward, as PlanLoad takes them; storey k's walls stand on slab k and reach slab k + 1 */
  storeys: LoadStorey[];
  /** the building's outline, metres, y up: the slabs' edge */
  outline: Pt[];
  /** supports under level 0, drawn as the pinned-support symbol (a symbol, not columns) */
  supports?: Pt[];
  /** floor to floor, metres */
  storeyH?: number;
  mode?: "compact" | "exploded";
  /** the level in focus (the one under the pointer in 2D); the others fade. null or absent: all alike */
  focus?: number | null;
  look?: LookName | Look3D;
  suggestions?: Suggestion3D[];
  /** the cores, as PlanCore takes them (canvas frame, y down): drawn as cores on every level but the roof, the lift's
   *  shaft, the stair as in 2D, an opening in the slab outlined in clay. Leave the cores' walls and slab cells out of
   *  `storeys` (they are not coloured by load). */
  cores?: Core3D[];
  /** a range brushed on the measure's card (range.tsx; hi may be Infinity): walls outside grey and faint, slab cells in
   *  it in their colour (in every look), cells outside not drawn */
  range?: [number, number] | null;
  /** walls selected in 2D, drawn in clay on the focus level (level 0 without one) */
  selected?: LoadSeg[];
  /** the tags beside the levels: "Floor 1" up, "Roof" for a last level without walls; false for none */
  tags?: boolean | ((level: number, n: number) => string);
  /** the pointer over a level in 3D (null when it leaves), so 3D can drive 2D too */
  onLevel?: (level: number | null) => void;
  /** the element under the pointer in 3D (the Structure Check, 2026-12-15), for a hover label as in 2D (Tip3D): `wall`
   *  and `cell` index storeys[level].walls and .slab as passed (cell absent on the slab outside every cell); `px` the
   *  point in px in the view's box. A wall wins over the slab under it. null off the building or on leave. */
  onHover?: (hit: Hover3D | null) => void;
  label?: string;
  className?: string;
  style?: CSSProperties;
};

type Cols = { canvas: string; ink: string; gray: string; gray2: string; paper: string; card: string; clay: string; clayDark: string; white: string; light: string; slab: string };
/** The theme's colours as hex, read from the tokens; read again when the theme changes. */
function useThemeCols(): Cols {
  const read = (): Cols => {
    const dark = document.documentElement.dataset.theme === "dark";
    const s = getComputedStyle(document.documentElement), v = (n: string, f: string) => toHex(s.getPropertyValue(n).trim()) ?? f;
    const c = { canvas: v("--st-canvas", dark ? "#1C1B19" : "#F4F1EA"), ink: v("--st-ink", "#141413"), gray: v("--st-gray", "#6f6c63"), gray2: v("--st-gray-2", "#A8A498"), paper: v("--st-paper", "#FAF9F5"), card: v("--st-card", "#F0EEE6"), clay: v("--st-clay", "#D97757"), clayDark: v("--st-clay-dark", "#9E4A30") };
    // the model white and the quiet slab: light in both themes (a white model reads on the dark canvas too)
    return { ...c, white: dark ? "#D9D5CB" : "#FBFAF7", light: dark ? "#6B675F" : "#C9C4B8", slab: dark ? "#8C887F" : "#DCD7CC" };
  };
  const [cols, setCols] = useState(read);
  useEffect(() => {
    const o = new MutationObserver(() => setCols(read()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    return () => o.disconnect();
  }, []);
  return cols;
}
function toHex(c: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + c.slice(1).split("").map((x) => x + x).join("");
  const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c);
  return m ? "#" + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("") : null;
}

/** The over-capacity hatch as a texture: one tile (HATCH_TILE), the top clay with 45° lines a pitch apart, a third of it wide. */
function hatchTexture(line: string): THREE.CanvasTexture {
  const n = 48, cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const g = cv.getContext("2d")!;
  g.fillStyle = UTIL_OVER_HATCH.fill;
  g.fillRect(0, 0, n, n);
  g.strokeStyle = line;
  g.lineWidth = n / Math.SQRT2 / 3;
  for (const o of [-n, 0, n]) { g.beginPath(); g.moveTo(o - n, n); g.lineTo(o + n, -n); g.stroke(); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function geometry(t: Tris): THREE.BufferGeometry | null {
  if (!t.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(t.pos, 3));
  const c = new Float32Array(t.col.length * 3);
  t.col.forEach((h, i) => c.set(linear(h), i * 3));
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  if (t.uv.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(t.uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

const FADE = 0.1;
const SPREAD_S = 0.5;
/** px kept free left of the building for the floor tags */
const TAG_ROOM = 100;

/** The storeys in 3D, filling their box; the background stays the page's (a transparent canvas). */
export function Storeys3D({ label: label0, className, style, ...p }: Storeys3DProps): ReactElement {
  const label = label0 ?? say("The building's storeys in 3D, coloured by their load", "Die Geschosse des Gebäudes in 3D, nach ihrer Ausnutzung eingefärbt", useLang());
  return (
    <div className={"st-storeys3d" + (className ? " " + className : "")} style={{ position: "relative", width: "100%", height: "100%", ...style }} role="img" aria-label={label}
      onPointerLeave={() => { p.onLevel?.(null); p.onHover?.(null); }}>
      <Canvas frameloop="demand" dpr={[1, 2]} gl={{ alpha: true, antialias: true }} camera={{ fov: 28, near: 0.5, far: 2000 }} style={{ background: "transparent", overflow: "visible" }}>
        <Scene {...p} />
      </Canvas>
    </div>
  );
}

function Scene({ storeys, outline, supports = [], storeyH = 3, mode = "compact", focus = null, look = "walls", suggestions = [], selected = [], tags = true, cores = [], range = null, onLevel, onHover }: Omit<Storeys3DProps, "label" | "className" | "style">) {
  const L: Look3D = typeof look === "string" ? LOOKS_3D[look] : look;
  const cols = useThemeCols();
  const invalidate = useThree((s) => s.invalidate);
  const n = storeys.length;

  // geometry per level: rebuilt when the result, the look or the theme changes, never on focus or mode
  const levels = useMemo(() => storeys.map((st, k) => buildLevel(st, k, storeyH, L, { white: cols.white, light: cols.light, slab: cols.slab }, range)), [storeys, storeyH, range?.[0], range?.[1], L.slab, L.walls, L.hardFrom, cols.white, cols.light, cols.slab]); // eslint-disable-line react-hooks/exhaustive-deps
  const geos = useMemo(() => levels.map((lv: Level3D) => ({ cells: geometry(lv.cells), hatchCells: geometry(lv.hatchCells), walls: geometry(lv.walls), hatchWalls: geometry(lv.hatchWalls), light: geometry(lv.light), out: geometry(lv.out), lines: lines(lv) })), [levels]);
  useEffect(() => () => geos.forEach((g) => Object.values(g).forEach((x) => x?.dispose())), [geos]);
  // the slab: with the cores' openings, and closed (the roof)
  const coreKey = cores.map((c) => `${c.x},${c.y},${c.w},${c.h},${c.entry},${c.type}`).join("|");
  const slabs = useMemo(() => {
    if (outline.length < 3) return null;
    const mk = (holes: boolean) => {
      const sh = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      if (holes) for (const c of cores) sh.holes.push(new THREE.Path([new THREE.Vector2(c.x, -c.y), new THREE.Vector2(c.x, -(c.y + c.h)), new THREE.Vector2(c.x + c.w, -(c.y + c.h)), new THREE.Vector2(c.x + c.w, -c.y)]));
      const g = new THREE.ExtrudeGeometry(sh, { depth: STOREYS_3D.slab, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      g.translate(0, -STOREYS_3D.slab, 0);
      return g;
    };
    return { open: cores.length ? mk(true) : mk(false), closed: mk(false) };
  }, [outline, coreKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { slabs?.open.dispose(); slabs?.closed.dispose(); }, [slabs]);
  const roofAt = n > 1 && !storeys[n - 1].walls.length ? n - 1 : -1;
  // the cores of one level (the same on every level), built from corePlan
  const coreGeos = useMemo(() => cores.map((c) => {
    const b = buildCore(c, storeyH, { shaft: cols.gray2, tread: cols.white, riser: cols.gray2 });
    return { shaft: geometry(b.shaft), steps: geometry(b.steps), ring: b.ring };
  }), [coreKey, storeyH, cols.gray2, cols.white]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => coreGeos.forEach((g) => { g.shaft?.dispose(); g.steps?.dispose(); }), [coreGeos]);

  // materials: solid and faded of each kind; rebuilt with the theme or the look
  const hatch = useMemo(() => hatchTexture(cols.clayDark), [cols.clayDark]);
  useEffect(() => () => hatch.dispose(), [hatch]);
  const mats = useMemo(() => {
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...o });
    const pair = (o: THREE.MeshStandardMaterialParameters) => {
      const solid = std(o), faded = std({ ...o, transparent: true, opacity: FADE * (o.opacity ?? 1), depthWrite: false });
      return { solid, faded };
    };
    const slabOp = L.slabOpacity, wallOp = L.wallOpacity ?? 1;
    return {
      cells: pair({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, transparent: slabOp < 1, opacity: slabOp < 1 ? Math.min(1, slabOp * 3) : 1 }),
      hatch: pair({ map: hatch, polygonOffset: true, polygonOffsetFactor: -1 }),
      steps: pair({ vertexColors: true }),
      walls: pair({ vertexColors: true, transparent: wallOp < 1, opacity: wallOp, depthWrite: wallOp >= 1 }),
      light: pair({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }),
      slab: pair({ color: cols.slab, transparent: slabOp < 1, opacity: slabOp, depthWrite: slabOp >= 1 }),
      add: { solid: std({ color: cols.clay, transparent: true, opacity: 0.38, depthWrite: false }), strong: std({ color: cols.clay, transparent: true, opacity: 0.62, depthWrite: false }) },
      sel: std({ color: cols.clay }),
      out: std({ vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false }),
      shaft: pair({ vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }),
      line: new THREE.LineBasicMaterial({ vertexColors: true }),
      lineFaded: new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: FADE * 2 }),
    };
  }, [hatch, cols.slab, cols.gray, cols.clay, L.slabOpacity, L.wallOpacity]);
  useEffect(() => () => Object.values(mats).forEach((m) => (m instanceof THREE.Material ? m.dispose() : Object.values(m).forEach((x) => x.dispose()))), [mats]);

  // the levels' heights: `spread` moves from compact (0) to exploded (1) in SPREAD_S, rendering only while it moves
  const spread = useRef(mode === "exploded" ? 1 : 0);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const place = () => groups.current.forEach((g, k) => g?.position.set(0, levelY(k, storeyH, spread.current), 0));
  useFrame((_, dt) => {
    const t = mode === "exploded" ? 1 : 0;
    if (spread.current === t) return;
    const s = Math.min(dt, 0.05) / SPREAD_S;
    spread.current = spread.current < t ? Math.min(t, spread.current + s) : Math.max(t, spread.current - s);
    place();
    invalidate();
  });
  useEffect(() => { place(); invalidate(); }); // eslint-disable-line react-hooks/exhaustive-deps

  // the camera: from front-left, about 30° above, the building filling the view; set once per building. A change of
  // mode, or of the host's size, refits it, keeping the direction the visitor turned it to. The tags keep their room inside the box, and may overflow it.
  const ex = useMemo(() => extent(outline, n, storeyH, mode === "exploded" ? 1 : 0), [outline, n, storeyH, mode]);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const target = useMemo(() => new THREE.Vector3(ex.cx, ex.h / 2, -ex.cy), [ex]);
  const placed = useRef<{ key: string; target: THREE.Vector3; size: string } | null>(null);
  useEffect(() => {
    const key = `${ex.cx},${ex.cy},${ex.w},${ex.d},${n}`, box = `${Math.round(size.width)}x${Math.round(size.height)}`;
    if (!size.width || (placed.current?.key === key && placed.current.target.equals(target) && placed.current.size === box)) return;
    const az = (-26 * Math.PI) / 180, el = (30 * Math.PI) / 180;
    const dir = placed.current?.key === key
      ? camera.position.clone().sub(placed.current.target).normalize()
      : new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    placed.current = { key, target: target.clone(), size: box };
    const r = Math.hypot(ex.w, ex.d, ex.h) / 2;
    // the tags sit left of the building: the picture shifts right by half their room and the fit keeps it free
    const room = tags === false ? 0 : Math.min(TAG_ROOM, size.width * 0.25), cam = camera as THREE.PerspectiveCamera;
    cam.setViewOffset(size.width, size.height, -room / 2, 0, size.width, size.height);
    const fov = (cam.fov * Math.PI) / 180, aspect = (size.width - room) / size.height;
    const dist = (r / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect)) / 2)) * 0.9;
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    invalidate();
  }, [ex, n, size.width, size.height, camera, target, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps

  const hover = useRef<number | null>(null);
  const over = (k: number) => (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (hover.current !== k) { hover.current = k; onLevel?.(k); } };
  // the element under the pointer: the nearest tagged hit (a wall within half a metre behind a slab hit wins), then
  // the wall nearest the point or the slab cell holding it, in plan metres of that level
  const gl = useThree((s) => s.gl);
  const hit = (k: number) => (e: ThreeEvent<PointerEvent>) => {
    over(k)(e);
    if (!onHover) return;
    const tagged = e.intersections.filter((i) => i.object.userData?.hit && i.object.userData.level === k);
    let h = tagged[0];
    if (!h) { onHover(null); return; }
    if (h.object.userData.hit === "slab") { const w = tagged.find((i) => i.object.userData.hit === "wall" && i.distance - h!.distance < 0.5); if (w) h = w; }
    const g = groups.current[k]; if (!g) return;
    const lp = g.worldToLocal(h.point.clone()), p: Pt = [lp.x, -lp.z], st = storeys[k];
    const r = gl.domElement.getBoundingClientRect(), px: [number, number] = [e.nativeEvent.clientX - r.left, e.nativeEvent.clientY - r.top];
    if (h.object.userData.hit === "wall") {
      let best = -1, bd = Infinity;
      st.walls.forEach((w, i) => { const d = segDist(p, w.a, w.b); if (d < bd) { bd = d; best = i; } });
      onHover(best >= 0 ? { level: k, kind: "wall", wall: best, px } : { level: k, kind: "slab", px });
      return;
    }
    const G = LOAD_CELL_M, ci = st.slab.findIndex((c) => p[0] >= c.x && p[0] < c.x + G && p[1] >= c.y && p[1] < c.y + G);
    onHover({ level: k, kind: "slab", cell: ci >= 0 ? ci : undefined, px });
  };
  const faded = (k: number) => focus !== null && focus !== undefined && k !== focus;
  const pick = <T,>(m: { solid: T; faded: T }, k: number) => (faded(k) ? m.faded : m.solid);
  const selLevel = focus ?? 0;
  // the tags at the outline's point furthest to the left of the default view, a little out and above the slab
  const tagAt = useMemo((): [number, number, number] => {
    if (!outline.length) return [0, 0.4, 0];
    const az = (-26 * Math.PI) / 180, side = (p: Pt) => p[0] * Math.cos(az) + p[1] * Math.sin(az);
    const q = outline.reduce((a, b) => (side(b) < side(a) ? b : a));
    return [q[0] - 1.2, 0.4, -q[1]];
  }, [outline]);

  return (
    <>
      <hemisphereLight args={["#ffffff", "#8a8478", 1.6]} />
      <directionalLight position={[ex.cx - ex.w, ex.h * 3 + 20, -ex.cy + ex.d * 2]} intensity={1.5} />
      <OrbitControls makeDefault target={target} enableDamping={false} maxPolarAngle={Math.PI * 0.48} minDistance={5} maxDistance={400} />
      {supports.map(([x, y], i) => <Support key={"c" + i} at={[x, -STOREYS_3D.slab, -y]} ink={cols.ink} ground={cols.canvas} faded={focus !== null && focus !== undefined && focus !== 0} />)}
      {geos.map((g, k) => (
        <group key={k} ref={(r) => { groups.current[k] = r; }} onPointerMove={hit(k)} onPointerOut={onHover ? () => onHover(null) : undefined}>
          {slabs ? <mesh geometry={k === roofAt ? slabs.closed : slabs.open} userData={{ hit: "slab", level: k }} material={pick(mats.slab, k)} renderOrder={faded(k) ? 2 : 0} /> : null}
          {k !== roofAt ? coreGeos.map((g, i) => (
            <group key={"core" + i}>
              {g.shaft ? <mesh geometry={g.shaft} material={pick(mats.shaft, k)} renderOrder={2} /> : null}
              {g.steps ? <mesh geometry={g.steps} material={pick(mats.steps, k)} /> : null}
              <Line points={g.ring} color={cols.clay} lineWidth={1.6} transparent opacity={faded(k) ? 0.2 : 1} />
            </group>
          )) : null}
          {g.cells ? <mesh geometry={g.cells} userData={{ hit: "slab", level: k }} material={pick(mats.cells, k)} renderOrder={faded(k) ? 2 : 1} /> : null}
          {g.hatchCells ? <mesh geometry={g.hatchCells} userData={{ hit: "slab", level: k }} material={pick(mats.hatch, k)} renderOrder={faded(k) ? 2 : 1} /> : null}
          {g.walls ? <mesh geometry={g.walls} userData={{ hit: "wall", level: k }} material={pick(mats.walls, k)} renderOrder={faded(k) || (L.wallOpacity ?? 1) < 1 ? 2 : 0} /> : null}
          {g.hatchWalls ? <mesh geometry={g.hatchWalls} userData={{ hit: "wall", level: k }} material={pick(mats.hatch, k)} renderOrder={faded(k) ? 2 : 0} /> : null}
          {g.out ? <mesh geometry={g.out} userData={{ hit: "wall", level: k }} material={mats.out} renderOrder={2} /> : null}
          {g.light ? <mesh geometry={g.light} userData={{ hit: "wall", level: k }} material={pick(mats.light, k)} renderOrder={2} /> : null}
          {g.lines ? <lineSegments geometry={g.lines} material={faded(k) ? mats.lineFaded : mats.line} /> : null}
          {suggestions.filter((s) => onLevel_(s.level, k, n)).map((s, i) => <Ghost key={i} s={s} h={storeyH - STOREYS_3D.slab} mats={mats.add} clay={cols.clay} />)}
          {tags ? <Html position={tagAt} center={false} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
            <span className="st-storeys3d-tag" data-focus={focus === k ? "" : undefined} data-faded={faded(k) ? "" : undefined}>{typeof tags === "function" ? tags(k, n) : tagText(k, storeys)}</span>
          </Html> : null}
          {k === selLevel ? selected.map(([a, b], i) => <SelWall key={"s" + i} a={a} b={b} h={storeyH - STOREYS_3D.slab} mat={mats.sel} />) : null}
        </group>
      ))}
    </>
  );
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** "Floor 1" up; the last level is "Roof" when nothing stands on it. */
export const tagText = (k: number, storeys: LoadStorey[]) => (k === storeys.length - 1 && storeys.length > 1 && !storeys[k].walls.length ? say("Roof", "Dach") : `${getLang() === "de" ? "Geschoss" : "Floor"} ${k + 1}`);

const onLevel_ = (l: Suggestion3D["level"], k: number, n: number) => (l === "all" ? k < n - 1 || n === 1 : Array.isArray(l) ? l.includes(k) : l === k);

function lines(lv: Level3D): THREE.BufferGeometry | null {
  if (!lv.lines.length) return null;
  const pos: number[] = [], col: number[] = [];
  for (const l of lv.lines) { pos.push(...l.a, ...l.b); const c = linear(l.col); col.push(...c, ...c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function useBox(a: Pt, b: Pt, w: number, h: number) {
  const g = useMemo(() => { const t: Tris = { pos: [], col: [], uv: [] }; wallBox(t, a, b, w, 0, h, "#ffffff"); return geometry(t); }, [a[0], a[1], b[0], b[1], w, h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => g?.dispose(), [g]);
  return g;
}

function Ghost({ s, h, mats, clay }: { s: Suggestion3D; h: number; mats: { solid: THREE.Material; strong: THREE.Material }; clay: string }) {
  const g = useBox(s.a, s.b, STOREYS_3D.inner + 0.04, h);
  if (s.change === "add") return g ? <mesh geometry={g} material={s.strong ? mats.strong : mats.solid} renderOrder={3} raycast={() => undefined} /> : null;
  // to take away: the wall's outline in clay, dashed, top and bottom and its two ends
  const P = (p: Pt, y: number): [number, number, number] => [p[0], y, -p[1]];
  const pts: [number, number, number][] = [P(s.a, 0.02), P(s.b, 0.02), P(s.b, h + 0.02), P(s.a, h + 0.02), P(s.a, 0.02)];
  return <Line points={pts} color={clay} lineWidth={s.strong ? 3 : 2} dashed dashSize={0.4} gapSize={0.25} renderOrder={3} />;
}

function SelWall({ a, b, h, mat }: { a: Pt; b: Pt; h: number; mat: THREE.Material }) {
  const g = useBox(a, b, STOREYS_3D.outline + 0.06, h + 0.04);
  return g ? <mesh geometry={g} material={mat} raycast={() => undefined} /> : null;
}

/** A pinned support: a triangle under the slab, its apex at the support, facing the camera, over a short ground line
 *  with four hatch ticks; ink on the canvas colour. Seen through the building it stays as a faint copy. */
function Support({ at, ink, ground, faded }: { at: [number, number, number]; ink: string; ground: string; faded: boolean }) {
  const S = SUPPORT_3D, h = S.h, b = S.base / 2;
  const tri = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, -b, -h, 0, b, -h, 0], 3)); return g; }, [b, h]);
  useEffect(() => () => tri.dispose(), [tri]);
  const gx = b + 0.35, ticks = [0, 1, 2, 3].map((i) => -gx + 0.25 + (i * (2 * gx - 0.5)) / 3);
  const lines = (o: number, test: boolean) => (
    <>
      <Line points={[[0, 0, 0], [-b, -h, 0], [b, -h, 0], [0, 0, 0]]} color={ink} lineWidth={1.4} transparent opacity={o} depthTest={test} />
      <Line points={[[-gx, -h, 0], [gx, -h, 0]]} color={ink} lineWidth={1.4} transparent opacity={o} depthTest={test} />
      {ticks.map((t, i) => <Line key={i} points={[[t, -h, 0], [t - 0.28, -h - 0.28, 0]]} color={ink} lineWidth={1.1} transparent opacity={o} depthTest={test} />)}
    </>
  );
  return (
    <Billboard position={at}>
      <mesh geometry={tri} raycast={() => undefined}><meshBasicMaterial color={ground} transparent opacity={faded ? 0.35 : 1} side={THREE.DoubleSide} /></mesh>
      {lines(faded ? 0.3 : 1, true)}
      {lines(0.2, false)}
    </Billboard>
  );
}
