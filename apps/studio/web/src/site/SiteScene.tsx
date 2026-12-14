// The 3D view of the Building step (H286; DESIGN.md 5.2, 5.3; IN15): the site model in three.js, loaded only when the
// 3D view is first opened (src/site/SiteLayer.tsx imports this file with React.lazy) and then kept mounted; it renders
// only on change (frameloop "demand"). Ported from the Demonstrator (SpatialTimber_Demonstrator, commit c17cebc:
// src/viewer/Scene.tsx without its post-processing and its fix for a scaled stage, BuildingSelect.tsx, GridTool.tsx)
// to three 0.183, @react-three/fiber 9 and drei 10, and changed: the pick and the grid are one tool, the roof's outline
// and north go into the building inputs (`onPick`), and the camera turns to the plan (`orthoFor`) before the 2D canvas
// takes over at the same pixels. Drawing the outline, cores and supports is done in 2D (5.3), not here.
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Html, Line, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { ViewerTransform } from "../building/herCanvas";
import { GRID_M, bearingTo, centredAnchor, defaultGrid, roofDims, edgeBearings, gridToScene, northDeg, orthoFor, outlineOfTriangles, planToScene, roofGridSegments, sceneToPlan, setbackProposal, snapBearing } from "./plan";
import type { P2, RoofDims, SiteRef, XZ } from "./plan";
import { flatRoof, flatShare, pickChecks, precheck, refusalOf, roofTrianglesAll } from "./precheck";
import type { PickCheck, RoofFace } from "./precheck";
import { SelectionChecks } from "./SelectionChecks";
import { SITE_3D } from "@spatialtimber/ui";
import type { SiteDef } from "./sites";
import { addressOf, loadAddresses } from "./addresses";
import { hasAddress, onAddress, takeAddress } from "./searchBus";
import { areaMeshes, fetchArea } from "./area";
import type { Address } from "./addresses";
import type { StoreysData } from "./storeysData";
import type { BuiltStoreys, StoreyStep } from "./storeys";
import { storeyPicks } from "./storeys";
import { Storeys3D, useBuiltStoreys } from "./Storeys3D";
import type { StoreysFrame } from "./Storeys3D";
import type { GroundData } from "./ground";
import { useThemeName } from "./GroundMap";
import { groundColours, look3d, mixRGB, onLook3d, over, palette, setLook3d } from "./look3d";
import type { Ground3d, Look3dPick, MapTokens, Palette } from "./look3d";
import { basePlane, catalogueRow, cityMaterial, cutoutMaterial, discMaterial, edgeMaterial, edgesOf, groundGroup, hatchNormal, hullMaterial, recolourGround, setTone, sharedUniforms, tonesOf, treeGroup, treeMaterial, trunkMaterial } from "./ground3d";
import type { TreeMats } from "./ground3d";
import { CityStream, groundBoxesAround, streamIndex } from "./stream";
import { MENU_ROOM, footRoom, markOf, menuLine, menuPlace, nextSelection, sameSet, screenBox, startSelection } from "./pickRule";
import type { Rect } from "./pickRule";
/** The least room kept free at the foot of the view (the menu and the pill stood 86 px up before H370). */
const FOOT_MIN = 86;

export type View3d = "2d" | "3d";

export type SiteSceneProps = {
  site: SiteDef;
  /** the site of the building version shown, if it has one */
  picked: SiteRef | null;
  /** her outline on the plan (the contours), drawn on the roof */
  contours: P2[][];
  /** the version shown is fixed: nothing can be picked */
  locked: boolean;
  /** the view asked for; the scene turns to it and says when it is there (`onShown`) */
  want: View3d;
  /** her canvas's view: the 3D picture of the plan matches it pixel for pixel */
  view: ViewerTransform;
  onPick: (site: SiteRef) => void;
  onShown: (v: View3d) => void;
  /** H290, IN81: "search", every building of the city shown, the address search and the pick; "focus", the picked
   *  building in its faded city, nothing to pick (the grid can be placed again) */
  mode: SiteMode;
  /** raised by the tool list's Grid: place the grid on the picked building's roof again */
  gridAsk: number;
  /** "Find another building" (focus) */
  onFind: () => void;
  /** back to the building in use without a change (search, when the selection is the building in use) */
  onKeep: () => void;
  /** H298 (IN16): the designed storeys as the design canvas holds them, in a step that shows them (Floor, Apartments,
   *  Walls), else null; the storey height; where the 2D view lands on the way back (the selected storey's place) */
  storeys?: StoreysData | null;
  step?: StoreyStep | null;
  storeyH?: number;
  onLand?: (view: ViewerTransform) => void;
};
export type SiteMode = "search" | "focus";

// ── the look: H356 (IN122, IN124, IN125) replaces the Demonstrator's colours by the styles of site/look3d.ts, drawn by
// site/ground3d.ts; the accent of the lines on the roof stays the studio's clay (ui's SITE_3D pick.line) ──────────────────
const ROOF_LINE = "#6f6b63";
const DIM_LINE = "#2b2a26";      // the width and length lines (R29): dark, so they read on the clay roof and the city
const CURRENT_EDGE_A = 0.95;     // H370: the edges of the building in use while another is looked for (the city's: 0.36)

const FOV = 34;
const TOP_FOV = 2;           // the last part of the turn: almost parallel, then the orthographic camera takes over
const TURN_S = 1.2;
const FADE_MS = 250;         // the 3D picture hands over to the 2D canvas (site.css .ss-layer transition)
const SNAP_DEG = 15;         // the grid's direction snaps to a roof edge's direction this near
const TREES_R = 400;         // H354: the trees drawn around the point looked at (m)
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** The orbit kept while the page lives (a remount of the scene comes back to it, R25). */
const memory = { pos: new THREE.Vector3(87, 69, 111), target: new THREE.Vector3(0, 6, 0) };
/** H356: the proof's slow motion of the turn (recordings of the transition); 1 in use. */
const proof = { slow: 1 };

type Phase = "pick" | "grid";

/** H370: the site model and the streamed city's index fetched ahead, while the page is idle (SiteLayer's `prefetch3d`),
 *  so the first 3D view finds them in memory. */
export function preload3d(model: string): void {
  useGLTF.preload(model);
  void streamIndex();
}

/** The faces of meshes that are not walls (turned up or down), each corner mapped by `to`, with their normal's up part,
 *  their mean height and their mesh (Q2, T032: site/precheck.ts picks the roof among them). */
function roofFaces(meshes: THREE.Mesh[], to: (x: number, z: number) => P2): RoofFace[] {
  const out: RoofFace[] = [];
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
      pa.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
      pb.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
      pc.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      n.subVectors(pb, pa).cross(e.subVectors(pc, pa));
      const len = n.length();
      if (len < 1e-9) continue;
      const t: [P2, P2, P2] = [to(pa.x, pa.z), to(pb.x, pb.z), to(pc.x, pc.z)];
      const ny = n.y / len;
      if (ny > 0.25 || ny < -0.5) out.push({ t, ny, y: (pa.y + pb.y + pc.y) / 3, part: m.name });
    }
  }
  return out;
}

/** The roof's triangles of meshes: with the pre-check (Q2, T032) the flat roof only (site/precheck.ts `flatRoof`),
 *  without it every face turned up as in version 53. */
function roofTris(meshes: THREE.Mesh[], to: (x: number, z: number) => P2): [P2, P2, P2][] {
  const faces = roofFaces(meshes, to);
  return precheck.on ? flatRoof(faces).tris : roofTrianglesAll(faces);
}

export default function SiteScene(props: SiteSceneProps): ReactElement {
  const { want, onShown } = props;
  // the layer: visible while the 3D view is shown or moving; its opacity hands over to the 2D canvas (a quarter second)
  const [shown, setShown] = useState<View3d | "moving">("2d");
  const [opacity, setOpacity] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const op = useRef(0);
  const fading = useRef<null | "in" | "out">(null);
  const director = useRef<{ faded: () => void } | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;

  const ended = (kind: "in" | "out") => {
    fading.current = null;
    if (kind === "out") { setShown("2d"); onShownRef.current("2d"); }
    else director.current?.faded();
  };
  // the director inside the canvas calls these; the fade's end is timed (a transition that does not run sends no event)
  const timer = useRef(0);
  const fadeTo = (kind: "in" | "out") => {
    fading.current = kind;
    const to = kind === "in" ? 1 : 0;
    window.clearTimeout(timer.current);
    if (op.current === to) return ended(kind);
    op.current = to;
    setOpacity(to);
    timer.current = window.setTimeout(() => ended(kind), FADE_MS + 20);
  };
  const ctl = useRef({
    fadeIn: () => fadeTo("in"),
    fadeOut: () => fadeTo("out"),
    show: () => setShown("moving"),
    loaded: () => setLoaded(true),
  });
  const arrived3d = () => { setShown("3d"); onShownRef.current("3d"); };

  // H290: the addresses of the site, the selection as the cards show it, and the World's two actions
  const [addresses, setAddresses] = useState<Address[]>([]);
  useEffect(() => {
    let live = true;
    void loadAddresses(props.site.addresses).then((a) => live && setAddresses(a));
    return () => { live = false; };
  }, [props.site.addresses]);
  const [sel, setSel] = useState<Selection | null>(null);
  const act = useRef<WorldActs>({ choose: () => undefined, chooseFar: async () => null, use: () => undefined, clear: () => undefined });
  // the buildings around a place elsewhere in Berlin are being loaded (R29); where they come from the cadastre
  const [loadingArea, setLoadingArea] = useState<string | null>(null);
  const useBtn = useRef<HTMLButtonElement>(null);
  const live3d = want === "3d" && shown === "3d";
  const searching = props.mode === "search" && !props.locked;
  const [chosen, setChosen] = useState<Address | null>(null);
  const selAddress = sel ? addressOf(addresses, sel.ids) ?? (chosen?.b && sel.ids.includes(chosen.b) ? chosen.a : null) ?? (sel.inUse ? props.picked?.address ?? null : null) : null;
  // H370 (the architect: "only single approval"): one click on "Use this building" switches the building; the plan's message
  // line says what happened and that Ctrl+Z brings the old one back (SiteLayer's onPick, apply.ts pickedWords)
  const use = () => {
    if (!sel) return;
    act.current.use(selAddress);
  };
  // IN118, IN120 (H355): the one address search stands in the Building tab; an address chosen there waits on the bus
  // (site/searchBus.ts) until this scene shows the city in 3D in search mode, then its building is selected and flown to
  const chooseAddress = (a: Address) => {
    setChosen(a);
    if (a.b) {
      act.current.choose(a);
      requestAnimationFrame(() => useBtn.current?.focus());
    } else void act.current.chooseFar(a).then((hit) => {
      if (hit) setChosen({ ...a, b: hit });
      requestAnimationFrame(() => useBtn.current?.focus());
    });
  };
  const [busTick, setBusTick] = useState(0);
  useEffect(() => onAddress(() => setBusTick((n) => n + 1)), []);
  useEffect(() => {
    if (!live3d || !searching || !loaded || !hasAddress()) return;
    const a = takeAddress();
    if (a) chooseAddress(a);
  }, [busTick, live3d, searching, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = live3d && searching && sel && sel.phase === "pick" && !props.storeys;
  // H298: the storeys (built while 3D is asked for) and the floor selector (null: all, the closed building)
  const built = useBuiltStoreys(props.storeys ?? null, props.step ?? null, props.storeyH ?? 2.8, want === "3d");
  const storeysOn = !!(built && built.storeys.length && props.storeys && props.step);
  const [storey, setStorey] = useState<number | null>(null);
  useEffect(() => { if (storey !== null && built && storey >= built.storeys.length) setStorey(null); }, [built, storey]);
  // H370: the menu stands next to the building picked last (pickRule.ts menuPlace): the World measures its outline on
  // screen whenever a picture is drawn (`onBox`), the menu is placed from it without a render of React
  const cardRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<Rect | null>(null);
  // the foot of the view kept free above the chat bar (two or three rows in a narrow view): the menu at the foot and the
  // pill stand above it (--ss-foot), the menu beside a building ends above it
  const placeFoot = (): number => {
    const lay = layer.current;
    if (!lay) return FOOT_MIN;
    const bars = [...document.querySelectorAll(".sn-talk")].map((b) => b.getBoundingClientRect());
    const foot = footRoom(lay.getBoundingClientRect(), bars, 10, FOOT_MIN);
    if (lay.style.getPropertyValue("--ss-foot") !== `${foot}px`) lay.style.setProperty("--ss-foot", `${foot}px`);
    return foot;
  };
  useEffect(() => {
    const lay = layer.current;
    placeFoot();
    if (!lay || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => placeFoot());
    ro.observe(lay);
    document.querySelectorAll(".sn-talk").forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const placeCard = () => {
    const el = cardRef.current, lay = layer.current;
    if (!el || !lay) return;
    const foot = placeFoot();
    el.classList.add("beside");   // measured as it stands beside a building (its width and wrap differ at the foot)
    const p = menuPlace(boxRef.current, { w: el.offsetWidth, h: el.offsetHeight }, { w: lay.clientWidth, h: lay.clientHeight }, { ...MENU_ROOM, bottom: Math.max(MENU_ROOM.bottom, foot) });
    if (p.at === "beside") {
      el.style.left = `${p.left}px`;
      el.style.top = `${p.top}px`;
      el.dataset.side = p.side;
    } else {
      el.classList.remove("beside");
      el.style.left = "";
      el.style.top = "";
      el.dataset.side = "bottom";
    }
  };
  const onBox = useRef((r: Rect | null) => {
    boxRef.current = r;
    placeCard();
  });
  const selKey = sel ? sel.ids.join(",") : "";
  useLayoutEffect(() => { if (card) placeCard(); });
  // the menu's size can change after it is placed (its words, a font coming): placed again
  useEffect(() => {
    const el = cardRef.current;
    if (!card || !el || typeof ResizeObserver === "undefined") return;
    let w = el.offsetWidth, h = el.offsetHeight;
    const ro = new ResizeObserver(() => { if (el.offsetWidth !== w || el.offsetHeight !== h) { w = el.offsetWidth; h = el.offsetHeight; placeCard(); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [card, selKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={layer}
      className={`ss-layer${shown === "moving" ? " moving" : ""}${loaded ? "" : " loading"}`}
      data-storeys={built ? `${built.storeys.length} storeys, ${built.triangles} triangles, built in ${built.ms.toFixed(1)} ms` : undefined}
      style={{ opacity: loaded ? opacity : 1, visibility: shown === "2d" && (loaded || want === "2d") ? "hidden" : "visible" }}
    >
      <Canvas frameloop="demand" dpr={[1, 2]} gl={{ antialias: true, alpha: true }} onCreated={(s) => { s.gl.toneMapping = THREE.ACESFilmicToneMapping; s.gl.toneMappingExposure = 0.9; }}>
        <Suspense fallback={null}>
          <World {...props} ctl={ctl.current} director={director} arrived3d={arrived3d} acts={act} onSelection={setSel} onLoading={setLoadingArea} built={storeysOn ? built : null} storey={storey} onStorey={setStorey} onBox={onBox.current} menuOn={!!card} />
        </Suspense>
      </Canvas>
      {!loaded && <div className="ss-hint">Loading the site model ...</div>}
      {live3d && storeysOn && built && (
        <div className="fl-pick ss-storeys3" role="radiogroup" aria-label="Storey shown">
          {storeyPicks(built.storeys, storey).map((x) => (
            <button type="button" role="radio" key={x.index ?? "all"} aria-checked={x.on} className={x.on ? "active" : ""} onClick={() => setStorey(x.index)} title={x.title}>{x.label}</button>
          ))}
        </div>
      )}
      {/* IN100: also over the designed storeys, so another building can be picked from the 3D view of any step */}
      {live3d && props.mode === "focus" && !props.locked && sel?.phase !== "grid" && (
        <div className="ss-find">
          <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={props.onFind}>Find another building</button>
        </div>
      )}
      {card && (
        <div ref={cardRef} key={selKey} className="ss-card" role="group" aria-label="the building selected">
          <span className="ss-card-t">
            <b>{selAddress ?? `${sel.ids.length} ${sel.ids.length === 1 ? "building" : "buildings"}`}</b>
            <span>{menuLine({ dims: sel.dims, height: sel.height, inUse: sel.inUse, count: sel.ids.length, cadastre: sel.cadastre })}</span>
            {/* variant A (2026-12-14): every building check as a row; when one fails, no "Use this building" */}
            {!sel.inUse && <SelectionChecks checks={sel.checks} />}
          </span>
          {sel.inUse ? (
            <button ref={useBtn} type="button" className="st-btn st-btn--sm st-btn--ink" onClick={props.onKeep}>Back to it</button>
          ) : sel.refused ? null : (
            <button ref={useBtn} type="button" className="st-btn st-btn--sm st-btn--ink" onClick={use}>Use this building</button>
          )}
          <button type="button" className="sd-x ss-clear" title="Clear the selection (Esc)" aria-label="Clear the selection" onClick={() => act.current.clear()}>×</button>
        </div>
      )}
      {loadingArea && <div className="ss-hint ss-loading">{loadingArea}</div>}
      <Hint {...props} hidden={!!card || !!loadingArea} storeysOn={storeysOn && want === "3d"} />
      <span className="ss-credit">{props.site.credit}</span>
    </div>
  );
}

/** What the World tells the cards: the roofs selected, their height, whether they are the building in use, their
 *  width and length along the grid. */
type Selection = { ids: string[]; height: number; inUse: boolean; phase: Phase; dims: [number, number] | null; cadastre: boolean; /** Q2: why it cannot be used, or null */ refused: string | null; /** the building checks at selection (precheck.ts `pickChecks`; none with the switch off or for the building in use) */ checks: PickCheck[] };
type WorldActs = { choose: (a: Address) => void; chooseFar: (a: Address) => Promise<string | null>; use: (address?: string | null) => void; clear: () => void };

// ── the width and length of the selection on its roof (R29): two dimension lines along the grid, with their numbers ──
function Dims3d({ d, g, y }: { d: RoofDims; g: { anchor: XZ; bearingDeg: number }; y: number }) {
  const off = 1.6, tick = 0.7;
  const P = (px: number, py: number): [number, number, number] => { const s = planToScene(px, py, g.anchor, g.bearingDeg); return [s.x, y, s.z]; };
  const top = d.y0 - off, right = d.x1 + off;
  const segs: [number, number, number][][] = [
    [P(d.x0, top), P(d.x1, top)], [P(d.x0, top - tick), P(d.x0, top + tick)], [P(d.x1, top - tick), P(d.x1, top + tick)],
    [P(right, d.y0), P(right, d.y1)], [P(right - tick, d.y0), P(right + tick, d.y0)], [P(right - tick, d.y1), P(right + tick, d.y1)],
  ];
  return (
    <group>
      {segs.map((p, i) => <Line key={i} points={p} color={DIM_LINE} lineWidth={2} depthTest={false} transparent renderOrder={10} toneMapped={false} />)}
      <Html position={P((d.x0 + d.x1) / 2, top - 1.4)} center zIndexRange={[4, 0]} className="ss-dim">{d.along.toFixed(2)} m</Html>
      <Html position={P(right + 1.6, (d.y0 + d.y1) / 2)} center zIndexRange={[4, 0]} className="ss-dim">{d.across.toFixed(2)} m</Html>
    </group>
  );
}

// ── the hint under the picture: what to do now (no panel, no buttons) ──────────────────────────────────────────
const hintBus = { set: (_: string) => undefined as void };
function Hint({ picked, locked, hidden, storeysOn }: SiteSceneProps & { hidden?: boolean; storeysOn?: boolean }) {
  const [text, setText] = useState("");
  useEffect(() => {
    hintBus.set = setText;
    return () => { hintBus.set = () => undefined; };
  }, []);
  const base = storeysOn ? "Click a storey or pick one on the left; on the storey picked, a click selects an apartment, as on the plan." : locked ? (picked ? "This version's building is fixed; the 3D view shows it." : "This version is fixed; start a change of the building to pick one.") : text;
  return base && !hidden ? <div className="ss-hint">{base}</div> : null;
}

type Ctl = { fadeIn: () => void; fadeOut: () => void; show: () => void; loaded: () => void };

/** The 2D map's tokens where the 3D view is drawn (the names GroundMap's `readTheme` reads). */
function readTokens(el: Element): MapTokens {
  const cs = getComputedStyle(el);
  const v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d;
  return {
    bg: v("--sn-canvas", "#1C1B19"), ink: v("--sn-ink-rgb", "236, 233, 225"), street: v("--gm-street", "rgba(0,0,0,.34)"),
    walk: v("--gm-walk", "rgba(236,233,225,.06)"), green: v("--gm-green", "rgba(157,178,127,.16)"), tree: v("--gm-tree", "rgba(150,178,118,.2)"),
    dark: document.documentElement.getAttribute("data-theme") !== "light",
  };
}

/** A project without a site: the storeys stand on a plain base at the scene's origin, the plan's x east (H298). */
const PLAIN = { anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 0 } as const;

/** The trees' colours in a style and theme (IN127): the crown as before; the drawn crown's outline in the edge colour
 *  over the crown (as a building's edges over its walls); the cut-out in the 2D map's crown colour; the trunk line as
 *  an edge that goes in the meeting with the plan; the floating crown's disc a soft shade of the ink. */
function recolourTrees(M: TreeMats, pal: Palette, G: Ground3d, dark: boolean): void {
  const set = (m: THREE.ShaderMaterial, c: RGB3, b: RGB3, mt: RGB3) => { m.uniforms.uC.value.set(...c); m.uniforms.uCB.value.set(...b); m.uniforms.uM.value.set(...mt); };
  set(M.crown, pal.crown, pal.crownBack, G.tree2d);
  set(M.flat, pal.crown, pal.crownBack, G.tree2d);
  set(M.hull, over(pal.edge, pal.edgeA, pal.crown), over(pal.edge, pal.edgeBackA, pal.crownBack), G.tree2d);
  set(M.cut, G.tree2d, mixRGB(G.tree2d, G.bg, 0.35), G.tree2d);
  const t = M.trunk.uniforms;
  t.uEdge.value.set(...pal.edge); t.uEdgeA.value = pal.edgeA; t.uEdgeB.value = pal.edgeBackA;
  M.disc.uniforms.uC.value.set(...(dark ? ([0, 0, 0] as RGB3) : G.ink)); M.disc.uniforms.uA.value = dark ? 0.32 : 0.12;
}
type RGB3 = [number, number, number];
/** The drawn crown's fill (IN130, IN131): matte, with a third of the crown's light left so the single volume reads. */
const FLAT_CROWN = 0.7;

function World(props: SiteSceneProps & { ctl: Ctl; director: { current: { faded: () => void } | null }; arrived3d: () => void; acts: { current: WorldActs }; onSelection: (s: Selection | null) => void; onLoading: (words: string | null) => void; built: BuiltStoreys | null; storey: number | null; onStorey: (i: number) => void; onBox: (r: Rect | null) => void; menuOn: boolean }) {
  const { site, picked, locked, want, view, contours, onPick, ctl, director, arrived3d, mode, gridAsk, acts, onSelection, onLoading, built, storey, onStorey, onBox, menuOn } = props;
  const { scene } = useGLTF(site.model);
  const size = useThree((s) => s.size);
  const set = useThree((s) => s.set);
  const invalidate = useThree((s) => s.invalidate);

  // ── cameras: the orbit's perspective one and the plan's orthographic one ─────────────────────────────────────
  const persp = useMemo(() => {
    const c = new THREE.PerspectiveCamera(FOV, 1, 0.5, 5000);
    c.position.copy(memory.pos);
    c.lookAt(memory.target);
    return c;
  }, []);
  const ortho = useMemo(() => Object.assign(new THREE.OrthographicCamera(), { manual: true }), []);
  const controls = useRef<{ target: THREE.Vector3; enabled: boolean; update: () => void } | null>(null);

  // ── the city's materials (H356, site/look3d.ts and ground3d.ts): the style picked, in the theme's colours; the ground
  // is the 2D map's. `fade` (1 in 3D, 0 on the plan) drives the meeting with the plan during the turn: in its last part
  // the buildings, their edges and the trees take the 2D map's tones, so the 2D canvas takes over without a seam ──────
  const gl = useThree((s) => s.gl);
  const root = useThree((s) => s.get);
  const theme = useThemeName();
  const [lk, setLk] = useState<Look3dPick>(() => look3d());
  useEffect(() => onLook3d(() => setLk(look3d())), []);
  const U = useMemo(() => sharedUniforms(), []);
  const G = useMemo(() => groundColours(readTokens(gl.domElement)), [theme, gl]); // eslint-disable-line react-hooks/exhaustive-deps
  const dark = theme !== "light";
  const pal = useMemo(() => palette(lk.look, dark), [lk.look, dark]);
  const clay = SITE_3D[dark ? "dark" : "light"].pick.line;
  const mats = useMemo(() => {
    const t = tonesOf(pal);
    const e = (c: boolean) => edgeMaterial(U, { color: pal.edge, a: pal.edgeA, backA: pal.edgeBackA, cut: c, outline: G.outline, outlineA: G.outlineA });
    return {
      base: cityMaterial(U, t.base), hover: cityMaterial(U, t.hover), picking: cityMaterial(U, t.picking), picked: cityMaterial(U, t.picked),
      // variant A (2026-12-14): a selection that fails the building checks, grey with a hatched roof, its edges dark
      refused: cityMaterial(U, t.refused),
      edge: e(true), edgePick: edgeMaterial(U, { color: pal.pickEdge, a: 0.55, backA: 0.55, cut: false, outline: G.outline, outlineA: G.outlineA }),
      edgeRefused: edgeMaterial(U, { color: pal.offEdge, a: 0.7, backA: 0.7, cut: false, outline: G.outline, outlineA: G.outlineA }),
      // H370: the building in use while another is looked for: its edges drawn crisp in the ink, its walls as the city's
      edgeCurrent: edgeMaterial(U, { color: pal.edge, a: CURRENT_EDGE_A, backA: CURRENT_EDGE_A, cut: false, outline: G.outline, outlineA: G.outlineA }),
      trees: {
        crown: treeMaterial(U, { color: pal.crown, back: pal.crownBack, meet: G.tree2d }), flat: treeMaterial(U, { color: pal.crown, back: pal.crownBack, meet: G.tree2d, flat: FLAT_CROWN }),
        hull: hullMaterial(U, { color: pal.edge, back: pal.edge, meet: G.tree2d, px: 1 }),
        trunk: trunkMaterial(U, { color: pal.edge, a: pal.edgeA, backA: pal.edgeBackA }),
        cut: cutoutMaterial(U, { color: G.tree2d, back: G.tree2d, meet: G.tree2d }), disc: discMaterial(U, { color: [0, 0, 0], a: 0.3 }),
      } as TreeMats,
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // a change of style or theme: new colours, the same geometry
  useLayoutEffect(() => {
    const t = tonesOf(pal);
    setTone(mats.base, t.base); setTone(mats.hover, t.hover); setTone(mats.picking, t.picking); setTone(mats.picked, t.picked); setTone(mats.refused, t.refused);
    const eu = mats.edge.uniforms;
    eu.uEdge.value.set(...pal.edge); eu.uEdgeA.value = pal.edgeA; eu.uEdgeB.value = pal.edgeBackA;
    for (const m of [mats.edge, mats.edgePick, mats.edgeCurrent, mats.edgeRefused]) { m.uniforms.uOut.value.set(...G.outline); m.uniforms.uOutA.value = G.outlineA; }
    mats.edgePick.uniforms.uEdge.value.set(...pal.pickEdge);
    mats.edgeRefused.uniforms.uEdge.value.set(...pal.offEdge);
    mats.edgeCurrent.uniforms.uEdge.value.set(...pal.edge);
    recolourTrees(mats.trees, pal, G, dark);
    U.uBg.value.set(...G.bg);
    sceneBg.setRGB(G.bg[0], G.bg[1], G.bg[2], THREE.SRGBColorSpace);
    recolourGround(groundRoot, G);
    base.material = baseMat(G);
    invalidate();
  }, [pal, G]); // eslint-disable-line react-hooks/exhaustive-deps
  const fade = useRef(0);
  const applyFade = () => {
    const f = fade.current;
    U.uMeet.value = THREE.MathUtils.smoothstep(1 - f, 0.35, 1);
  };
  // the ground: the 2D map's box around the building in use (or the site), and around every place loaded elsewhere
  const sceneBg = useMemo(() => new THREE.Color(), []);
  const groundRoot = useMemo(() => { const g = new THREE.Group(); g.name = ""; return g; }, []);
  const base = useMemo(() => basePlane(U, G), []); // eslint-disable-line react-hooks/exhaustive-deps
  const baseMat = (g: Ground3d) => { const m = base.material as THREE.ShaderMaterial; m.uniforms.uC.value.set(...g.bg); return m; };
  // H354: every box of the ground comes from the server's cache only (`site_ground_cached`); a box not there yet is
  // fetched by the server in the background and asked for again, so no request waits for the WFS while it holds the
  // app's lock (the city's cells would wait behind it). A box that comes while the view moves is drawn when it rests (its
  // triangles take a tenth of a second or more). The trees of a box are kept in parts of 250 m, shown only within 400 m of
  // the point looked at (beyond, the fog thins them and their crowns cost the most of a picture: H354's measures).
  type GroundBox = { d: GroundData; trees: THREE.Group | null; g?: THREE.Group; retry?: number; parts?: THREE.Group[] };
  const grounds = useRef(new Map<string, GroundBox>());
  const wantGround = useRef(new Map<string, { x: number; z: number; r: number }>());
  const treeParts = (d: GroundData): { all: THREE.Group; parts: THREE.Group[] } => {
    const by = new Map<string, number[][]>();
    for (const t of d.tr ?? []) {
      const k = `${Math.floor(t[0] / 2500)}_${Math.floor(t[1] / 2500)}`;   // decimetres: 250 m
      (by.get(k) ?? by.set(k, []).get(k)!).push(t);
    }
    const all = new THREE.Group();
    all.name = "trees";
    const parts: THREE.Group[] = [];
    for (const [k, tr] of by) {
      const [i, j] = k.split("_").map(Number);
      const g = treeGroup(tr, lk.tree, lk.tree3d, mats.trees, lk.crown);   // H356b, H356c: the form and style of the site's trees
      g.userData.centre = [(i + 0.5) * 250, (j + 0.5) * 250];
      all.add(g);
      parts.push(g);
    }
    return { all, parts };
  };
  const pollGround = () => {
    const now = performance.now();
    for (const [key, b] of wantGround.current) {
      const have = grounds.current.get(key);
      if (have?.d || (have?.retry ?? 0) > now) continue;
      grounds.current.set(key, { d: null as unknown as GroundData, trees: null, retry: now + 4000 });
      void fetch(`/api/studio/site_ground_cached?x=${b.x.toFixed(2)}&z=${b.z.toFixed(2)}&r=${b.r}`).then((r) => r.json()).then((d: GroundData & { pending?: boolean }) => {
        if (d.pending || !wantGround.current.has(key)) return;   // asked again after the retry time
        arrived.current.set(key, d);
        if (!moving()) drawGround();
      }, () => undefined);
    }
  };
  /** The boxes come: drawn one at a time while the view rests. */
  const arrived = useRef(new Map<string, GroundData>());
  const moving = () => performance.now() - rest.current.t < 500 && stage.current === "3d";
  const drawGround = () => {
    const [key, d] = arrived.current.entries().next().value ?? [];
    if (!key || !d) return;
    arrived.current.delete(key);
    if (!wantGround.current.has(key)) return;
    const g = groundGroup(d, G, U);
    groundRoot.add(g);
    const { all, parts } = treeParts(d);
    groundRoot.add(all);
    grounds.current.set(key, { d, trees: all, g, parts });
    showTrees();
    invalidate();
  };
  const addGround = (x: number, z: number, r = 500) => {
    const key = `${Math.round(x / 10)}_${Math.round(z / 10)}`;
    if (!wantGround.current.has(key)) wantGround.current.set(key, { x, z, r });
    pollGround();
  };
  /** The trees within the fog of the point looked at are shown, the others not (their instances cost even unseen). */
  const showTrees = () => {
    const r = rest.current;
    if (!Number.isFinite(r.x)) return;
    let changed = false;
    for (const v of grounds.current.values()) for (const p of v.parts ?? []) {
      const [cx, cz] = p.userData.centre as [number, number];
      const on = Math.hypot(Math.max(Math.abs(cx - r.x) - 125, 0), Math.max(Math.abs(cz - r.z) - 125, 0)) < TREES_R;
      if (p.visible !== on) { p.visible = on; changed = true; }
    }
    if (changed) invalidate();
  };
  useEffect(() => { addGround(picked?.anchor.x ?? 0, picked?.anchor.z ?? 0); }, [picked?.anchor.x, picked?.anchor.z]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── H354 (IN119, IN123): the rest of Berlin around the view: the city model's cells (site/stream.ts) follow the point
  // looked at as it moves; the ground's 1 km boxes follow when the view rests ────────────────────────────────────────
  const stream = useMemo(() => new CityStream({ city: mats.base, edge: mats.edge }, () => invalidate()), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stream.disposeAll(), [stream]);
  const rest = useRef({ x: NaN, z: NaN, t: 0 });
  useEffect(() => {
    const id = window.setInterval(() => {
      const r = rest.current;
      if (stage.current !== "3d" || !Number.isFinite(r.x)) return;
      showTrees();
      if (performance.now() - r.t >= 500) {
        drawGround();
        for (const b of groundBoxesAround(r.x, r.z)) if (!wantGround.current.has(b.key)) wantGround.current.set(b.key, { x: b.x, z: b.z, r: 505 });
        // the boxes far away go
        for (const [k, b] of wantGround.current) {
          if (Math.hypot(b.x - r.x, b.z - r.z) < 2200) continue;
          wantGround.current.delete(k);
          const v = grounds.current.get(k);
          for (const o of [v?.g, v?.trees]) { if (!o) continue; groundRoot.remove(o); o.traverse((m) => (m as THREE.Mesh).geometry?.dispose()); }
          grounds.current.delete(k);
        }
      }
      pollGround();
    }, 400);
    return () => window.clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // another form of the trees: the instances made anew from the data kept
  const treeForm = useRef(`${lk.tree} ${lk.tree3d} ${lk.crown}`);
  useEffect(() => {
    if (treeForm.current === `${lk.tree} ${lk.tree3d} ${lk.crown}`) return;
    treeForm.current = `${lk.tree} ${lk.tree3d} ${lk.crown}`;
    for (const [k, v] of grounds.current) {
      if (!v.d) continue;
      if (v.trees) { groundRoot.remove(v.trees); v.trees.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
      const { all, parts } = treeParts(v.d);
      groundRoot.add(all);
      grounds.current.set(k, { ...v, trees: all, parts });
    }
    showTrees();
    invalidate();
  }, [lk.tree, lk.tree3d, lk.crown]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The edges of a building of the city, kept on its mesh (not picked by the pointer). */
  const addEdges = (mesh: THREE.Mesh) => {
    if (mesh.userData.edges) return;
    const ls = new THREE.LineSegments(edgesOf(mesh.geometry as THREE.BufferGeometry), mats.edge);
    ls.raycast = () => undefined;
    ls.renderOrder = 2;
    mesh.add(ls);
    mesh.userData.edges = ls;
  };

  useLayoutEffect(() => {
    const all: THREE.Mesh[] = [];
    scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) all.push(mesh); });
    for (const mesh of all) {
      if (!mesh.name) mesh.name = mesh.uuid;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      addEdges(mesh);
    }
  }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── the pick: one or several roofs, then the anchor at a roof corner and the direction along a roof edge ─────────
  // H370: the search starts with nothing selected (the building in use keeps its own calm mark), the focus with the
  // building in use (pickRule.ts startSelection)
  const [selected, setSelected] = useState<string[]>(() => startSelection(mode, picked?.buildings));
  const selRef = useRef(selected);
  selRef.current = selected;
  const [phase, setPhase] = useState<Phase>("pick");
  const [hovered, setHovered] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<XZ | null>(null);
  const [dirEnd, setDirEnd] = useState<XZ | null>(null);
  const [bearing, setBearing] = useState(picked?.bearingDeg ?? 90);
  // a new building version (another project, going back): the selection is the version's again
  const pickedKey = picked ? `${picked.buildings.join(",")}|${picked.anchor.x}|${picked.bearingDeg}` : "";
  useEffect(() => {
    setSelected(startSelection(mode, picked?.buildings));
    setPhase("pick");
    setAnchor(null);
    setDirEnd(null);
  }, [pickedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── the rest of Berlin (R29): the buildings around a place, loaded from the server and added to the site model ──────
  const [areaTick, setAreaTick] = useState(0);
  const areas = useRef<{ x: number; z: number; r: number }[]>([]);
  const cadastre = useRef(new Set<string>());
  const names = () => { const n = new Set<string>(); scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) n.add(o.name); }); return n; };
  const loadArea = async (x: number, z: number, label: string): Promise<{ hit: string | null; source: string } | null> => {
    onLoading(`Loading the buildings around ${label} ...`);
    try {
      const a = await fetchArea(x, z);
      const ms = areaMeshes(a, names(), mats.base);
      const g = new THREE.Group();
      g.name = `area ${x.toFixed(0)},${z.toFixed(0)}`;
      ms.forEach((m) => { m.castShadow = m.receiveShadow = false; addEdges(m); g.add(m); });
      addGround(x, z);
      scene.add(g);
      if (a.source === "cadastre") ms.forEach((m) => cadastre.current.add(m.name));
      areas.current.push({ x, z, r: a.r });
      setAreaTick((t) => t + 1);
      onLoading(null);
      return { hit: a.hit, source: a.source };
    } catch (e) {
      onLoading(`The buildings around ${label} could not be loaded: ${(e as Error).message}`);
      return null;
    }
  };
  // a building version picked elsewhere in Berlin: its buildings are loaded when the scene opens
  useEffect(() => {
    if (!picked) return;
    const have = names();
    if (picked.buildings.every((id) => have.has(id))) return;
    void loadArea(picked.anchor.x, picked.anchor.z, picked.address ?? "the building in use").then(() => {
      // the view comes to the building once its city is there (a turn under way takes it as its goal)
      if (anim.current?.kind === "up" && !builtRef.current) anim.current.to = buildingPose(picked.buildings);
      else if (stage.current === "3d" && !busy.current && !builtRef.current) flyTo(picked.buildings);
    });
  }, [pickedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the buildings drawn as meshes of their own (the site model, the areas loaded) are blanked in the streamed cells
  useEffect(() => { stream.setHidden(names()); }, [scene, areaTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const meshesOf = (ids: string[]) => {
    const set = new Set(ids);
    const out: THREE.Mesh[] = [];
    scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && set.has(m.name)) out.push(m); });
    return out;
  };
  // the roof corners (for the anchor and the direction) and the selection's height
  const geo = useMemo(() => {
    const meshes = meshesOf(selected);
    if (!meshes.length) return null;
    const box = new THREE.Box3();
    meshes.forEach((m) => box.expandByObject(m));
    const v = new THREE.Vector3();
    const corners = new Map<string, XZ>();
    const foot: XZ[] = [];
    for (const m of meshes) {
      const pos = (m.geometry as THREE.BufferGeometry).attributes.position;
      m.updateWorldMatrix(true, false);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        foot.push({ x: v.x, z: v.z });
        if (v.y >= box.max.y - 1.0) corners.set(`${Math.round(v.x * 4)},${Math.round(v.z * 4)}`, { x: v.x, z: v.z });
      }
    }
    const edges = edgeBearings(outlineOfTriangles(roofTris(meshes, (x, z) => [x, z])));
    // Q2 (T032): with the pre-check the roof's height is that of the flat roof taken (not a lift's housing above it)
    const flatH = precheck.on ? flatRoof(roofFaces(meshes, (x, z) => [x, z])).height : null;
    return { meshes, height: flatH ?? Math.round(box.max.y * 100) / 100, corners: [...corners.values()], foot, edges };
  }, [scene, selected, areaTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const same = sameSet;
  const nearest = (p: XZ, among: XZ[]) => among.reduce((best, c) => ((c.x - p.x) ** 2 + (c.z - p.z) ** 2 < (best.x - p.x) ** 2 + (best.z - p.z) ** 2 ? c : best), among[0]);

  /** The picked building as the building inputs keep it: the roof's outline from its roof faces, on the plan. */
  const finish = (a: XZ, b: number, address?: string | null) => {
    if (!geo) return;
    const roof = outlineOfTriangles(roofTris(geo.meshes, (x, z) => sceneToPlan(x, z, a, b)));
    if (!roof.length) return;
    const r = (x: number) => Math.round(x * 1e4) / 1e4;
    const keep = address ?? (picked && same(picked.buildings, selected) ? picked.address : undefined);
    onPick({ id: site.id, buildings: [...selected], anchor: { x: r(a.x), z: r(a.z) }, bearingDeg: r(b), roofHeight: geo.height, northDeg: northDeg(r(b)), setback: "first-grid-line", roof, ...(keep ? { address: keep } : {}) });
  };

  // H290 (R29): the selection's grid as "Use this building" would set it, and its width and length along that grid
  // Q2 (T032): with the pre-check, why the selection cannot be used (no flat roof, or one too small for an outline)
  // 2026-12-14: every building check measured (precheck.ts `pickChecks`): the roof's flat share, the size, the
  // structure model's raster and the shape; `refused` holds the words of those that fail
  const sized = useMemo((): { g: { anchor: XZ; bearingDeg: number } | null; d: RoofDims | null; refused: string | null; checks: PickCheck[] } | null => {
    if (!geo) return null;
    const faces = roofFaces(geo.meshes, (x, z) => [x, z]);
    const rings = outlineOfTriangles(precheck.on ? flatRoof(faces).tris : roofTrianglesAll(faces));
    const inUse = !!picked && same(picked.buildings, selected);
    const check = precheck.on && !inUse;
    const verdict = (proposal: P2[] | null) => { const checks = pickChecks(flatShare(faces), proposal); return { checks, refused: refusalOf(checks) }; };
    const g = inUse ? { anchor: picked!.anchor, bearingDeg: picked!.bearingDeg } : defaultGrid(rings);
    if (!g) return check ? { g: null, d: null, ...verdict(null) } : null;
    const plan = inUse ? picked!.roof : rings.map((r) => r.map(([x, z]) => sceneToPlan(x, z, g.anchor, g.bearingDeg)));
    const d = roofDims(plan);
    const v = check ? verdict(setbackProposal(plan, GRID_M, 0)) : { checks: [], refused: null };
    if (!d) return check ? { g: null, d: null, ...(v.refused ? v : verdict(null)) } : null;
    return { g, d, ...v };
  }, [geo, picked, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // what the cards on the canvas show of the selection
  useEffect(() => {
    onSelection(geo && selected.length ? { ids: [...selected], height: geo.height, inUse: !!picked && same(picked.buildings, selected), phase, dims: sized?.d ? [sized.d.width, sized.d.length] : null, cadastre: selected.some((id) => cadastre.current.has(id)), refused: sized?.refused ?? null, checks: sized?.checks ?? [] } : null);
  }, [geo, selected, picked, phase, sized]); // eslint-disable-line react-hooks/exhaustive-deps

  // the hint for the phase
  useEffect(() => {
    if (locked) return;
    const n = selected.length;
    const h = geo ? `${n} ${n === 1 ? "roof" : "roofs"}, ${geo.height.toFixed(1)} m high` : "";
    hintBus.set(
      phase === "grid"
        ? anchor
          ? "Move along a roof edge to turn the grid, click to fix it and go to the plan. Esc: back."
          : "Click a roof corner for the grid's origin. Esc: back."
        : mode === "focus"
          ? picked ? `The building in use in its city: ${picked.address ? `${picked.address}, ` : ""}${h}.` : ""
          : !n
            ? "Search an address in the Design Brief's Building tab, or click the building to build on. Shift-click adds more roofs."
            : `${h}.`,
    );
  }, [phase, anchor, selected, geo, picked, locked, mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || want !== "3d") return;
      if (phase === "grid") { anchor ? (setAnchor(null), setDirEnd(null)) : (setPhase("pick"), mode === "focus" && picked && setSelected([...picked.buildings])); invalidate(); }
      else if (mode === "search" && !locked) setSelected([]);   // Esc clears the selection (R29)
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, anchor, want, invalidate, mode, picked, locked]);

  // the city's colours for the phase
  // H290, IN81: in search every building shows, the one under the pointer lights up and the building in use stays
  // marked; in focus the city steps back in tone around the building in use and stays solid (H356, IN124 5i), and with
  // the look "ii" the buildings between the eye and it are cut away near it (`backTo`, `cutTo`, eased in useFrame)
  // H370: the selected buildings are the only orange ones; the building in use, not selected, keeps a calm mark (its
  // edges crisp, a label), pickRule.ts markOf
  useLayoutEffect(() => {
    const inUse = picked?.buildings ?? [];
    // variant A (2026-12-14): the checks are for the whole selection, so every building of it is refused alike
    const st = { selected, inUse, hovered, mode, phase, refused: !!sized?.refused };
    // the hatch along the selection's grid, as "Use this building" would set it (north-south bearing without one)
    mats.refused.uniforms.uHatchN.value.set(...hatchNormal(sized?.g?.bearingDeg ?? 90));
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mk = markOf(mesh.name, st);
      mesh.material = mk === "picked" ? mats.picked : mk === "picking" ? mats.picking : mk === "refused" ? mats.refused : mk === "hover" ? mats.hover : mats.base;
      const ls = mesh.userData.edges as THREE.LineSegments | undefined;
      if (ls) ls.material = mk === "picked" || mk === "picking" ? mats.edgePick : mk === "refused" ? mats.edgeRefused : mk === "current" ? mats.edgeCurrent : mats.edge;
    });
    invalidate();
  }, [scene, selected, hovered, phase, picked, mats, invalidate, mode, areaTick, sized]);
  // the label of the building in use while another is looked for: over the middle of its roof
  const currentAt = useMemo(() => {
    const ms = picked && mode === "search" && !locked ? meshesOf(picked.buildings) : [];
    if (!ms.length) return null;
    const box = new THREE.Box3();
    ms.forEach((m) => box.expandByObject(m));
    const c = box.getCenter(new THREE.Vector3());
    return [c.x, box.max.y + 4, c.z] as [number, number, number];
  }, [pickedKey, areaTick, mode, locked, scene]); // eslint-disable-line react-hooks/exhaustive-deps
  const showCurrent = !!currentAt && !built && phase === "pick" && !!picked && markOf(picked.buildings[0], { selected, inUse: picked.buildings, hovered: null, mode, phase }) === "current";

  // H370: the outline on screen of the building picked last, for the menu beside it (measured when a picture is drawn)
  const lastBox = useMemo(() => {
    const last = selected[selected.length - 1];
    const ms = last ? meshesOf([last]) : [];
    if (!ms.length) return null;
    const box = new THREE.Box3();
    ms.forEach((m) => box.expandByObject(m));
    const out: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
    return out;
  }, [selected, areaTick, scene]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastRect = useRef<string>("");
  const PV = useMemo(() => new THREE.Vector3(), []);
  const measureMenu = (camera: THREE.Camera, w: number, h: number) => {
    let r: Rect | null = null;
    if (menuOn && lastBox) {
      camera.updateMatrixWorld();
      r = screenBox(lastBox.map((v) => { PV.copy(v).project(camera); return { x: PV.x, y: PV.y, z: PV.z }; }), w, h);
    }
    const key = r ? `${Math.round(r.x0)},${Math.round(r.y0)},${Math.round(r.x1)},${Math.round(r.y1)}` : "";
    if (key === lastRect.current) return;
    lastRect.current = key;
    onBox(r);
  };
  useFrame((st) => measureMenu(st.camera, st.size.width, st.size.height));
  useLayoutEffect(() => { const st = root(); measureMenu(st.camera, st.size.width, st.size.height); }, [lastBox, menuOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const backTo = useRef(0), cutTo = useRef(0);
  backTo.current = mode === "focus" && !!picked ? 1 : 0;
  cutTo.current = backTo.current && lk.after === "ii" ? 1 : 0;
  // where the cut-away looks: the building in use, its middle and its half width
  useEffect(() => {
    const ms = picked ? meshesOf(picked.buildings) : [];
    if (!ms.length) return;
    const box = new THREE.Box3();
    ms.forEach((m) => box.expandByObject(m));
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    U.uPickC.value.set(c.x, Math.max(c.y, sz.y * 0.6), c.z);
    U.uPickR.value = Math.hypot(sz.x, sz.z) / 2;
    invalidate();
  }, [pickedKey, areaTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { invalidate(); }, [mode, lk.after, picked, invalidate]);

  const busy = useRef(false);   // the camera is turning: no input
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (locked || busy.current || phase !== "pick" || mode !== "search") return;
    e.stopPropagation();
    if (e.object.name !== hovered) setHovered(e.object.name || null);
  };
  // a click selects one building (another click another one instead), Shift-click adds or removes roofs, a click on
  // empty ground or Esc clears; "Use this building" then sets the grid and turns to the plan (H290, R29); in focus
  // nothing is picked (IN81: "Find another building" goes back to search)
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (locked || busy.current || phase !== "pick" || mode !== "search" || e.delta > 4) return;
    e.stopPropagation();
    const id = e.object.name;
    if (!id) return;
    // H370: one selection unless Shift (pickRule.ts nextSelection): a click selects that building alone
    setSelected(nextSelection(selected, id, e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey));
  };
  const onGround = (e: ThreeEvent<MouseEvent>) => {
    if (locked || busy.current || phase !== "pick" || mode !== "search" || e.delta > 4) return;
    // H354: a building of the streamed city: its area is loaded (its buildings become meshes of their own) and it is
    // selected, as an address searched there would be
    const hit = stream.pick(e.ray);
    if (hit) { void pickStreamed(hit.id, hit.point.x, hit.point.z, e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey); return; }
    setSelected([]);
  };
  const pickStreamed = async (id: string, x: number, z: number, multi: boolean) => {
    const r = await loadArea(x, z, "the building clicked");
    const pick = names().has(id) ? id : r?.hit ?? null;
    if (!pick) return;
    setPhase("pick");
    setSelected((s) => (multi ? (s.includes(pick) ? s : [...s, pick]) : [pick]));
  };

  // the actions of the cards: an address chosen (select its building, fly to it), "Use this building", clear
  acts.current = {
    choose: (a) => {
      if (!a.b || busy.current) return;
      setPhase("pick");
      setSelected([a.b]);
      flyTo([a.b]);
    },
    // an address elsewhere in Berlin: load the buildings around it, select the one at the address, fly there
    chooseFar: async (a) => {
      if (busy.current) return null;
      const near = areas.current.some((c) => Math.hypot(c.x - a.x, c.z - a.z) < c.r * 0.5);
      const r = near ? null : await loadArea(a.x, a.z, a.a);
      const hit = r?.hit ?? null;
      setPhase("pick");
      if (hit) { setSelected([hit]); requestAnimationFrame(() => flyTo([hit])); }
      else { setSelected([]); flyToPoint(a.x, a.z); if (!near && r) { onLoading(`No building of the model stands at ${a.a}`); window.setTimeout(() => onLoading(null), 4000); } }
      return hit;
    },
    use: (address) => {
      if (!sized?.g || sized.refused || busy.current) return;
      finish(sized.g.anchor, sized.g.bearingDeg, address);
    },
    clear: () => setSelected([]),
  };
  // the tool list's Grid: place the grid on the roof of the building in use again
  const askSeen = useRef(gridAsk);
  useEffect(() => {
    if (gridAsk === askSeen.current) return;
    askSeen.current = gridAsk;
    if (!picked || locked) return;
    setSelected([...picked.buildings]);
    setPhase("grid");
    setAnchor(null);
    setDirEnd(null);
  }, [gridAsk]); // eslint-disable-line react-hooks/exhaustive-deps
  // back in search: nothing selected (the building in use keeps its calm mark); in focus: the building in use (H370)
  useEffect(() => {
    setSelected(startSelection(mode, picked?.buildings));
    setPhase("pick");
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const onPlaneMove = (e: ThreeEvent<PointerEvent>) => {
    if (phase !== "grid" || !geo || busy.current) return;
    e.stopPropagation();
    const p = { x: e.point.x, z: e.point.z };
    if (!anchor) { setDirEnd(nearest(p, geo.corners)); invalidate(); return; }
    const len = Math.hypot(p.x - anchor.x, p.z - anchor.z);
    if (len > 0.4) {
      // the direction follows the pointer and lies along the roof's edges when it comes near them
      const b = snapBearing(bearingTo(anchor, p), geo.edges, SNAP_DEG);
      setBearing(b);
      setDirEnd(gridToScene(len, 0, anchor, b));
    }
    invalidate();
  };
  const onPlaneClick = (e: ThreeEvent<MouseEvent>) => {
    if (phase !== "grid" || !geo || busy.current || e.delta > 4) return;
    e.stopPropagation();
    if (!anchor) { setAnchor(nearest({ x: e.point.x, z: e.point.z }, geo.corners)); setDirEnd(null); return; }
    if (!dirEnd) return;
    setPhase("pick");
    // R33 (H300): the grid placed by hand keeps its direction and is centred on the roof like the default one
    const roofPts = outlineOfTriangles(roofTris(geo.meshes, (x, z) => [x, z])).flat();
    finish(centredAnchor(roofPts, bearing) ?? anchor, bearing, null);
  };

  // ── the grid on the roof while it is placed ───────────────────────────────────────────────────────────────────
  const gridGeo = useMemo(() => {
    if (phase !== "grid" || !anchor || !dirEnd || !geo) return null;
    const { minor, major } = roofGridSegments(geo.foot, anchor, bearing, geo.height + 0.05);
    const mk = (a: number[]) => new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(a, 3));
    return { minor: mk(minor), major: mk(major) };
  }, [phase, anchor, dirEnd, bearing, geo]);
  useEffect(() => () => { gridGeo?.minor.dispose(); gridGeo?.major.dispose(); }, [gridGeo]);

  // ── the lines on the roof plane: the roof's outline and her outline (they stay when the city fades) ────────────
  const planY = picked?.roofHeight ?? 0;
  const lines = useMemo(() => {
    if (!picked) return [] as { pts: [number, number, number][]; color: string; w: number }[];
    const ring = (r: P2[], color: string, w: number) => ({ pts: [...r, r[0]].map(([x, y]) => { const s = planToScene(x, y, picked.anchor, picked.bearingDeg); return [s.x, planY + 0.05, s.z] as [number, number, number]; }), color, w });
    return [...picked.roof.map((r) => ring(r, ROOF_LINE, 1.5)), ...contours.filter((c) => c.length >= 3).map((c) => ring(c, clay, 2))];
  }, [picked, contours, planY, clay]);

  // ── the director: the orbit, the turn to the plan and back (IN15) ────────────────────────────────────────────
  const anim = useRef<null | { kind: "down" | "up" | "fly"; t: number; from: { pos: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3; fov: number }; to: { pos: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3; fov: number } }>(null);
  const stage = useRef<View3d | "moving">("2d");
  const wantRef = useRef<View3d>("2d");   // the scene starts on the plan; a first `want` of 3D turns up like any other
  const viewRef = useRef(view);
  viewRef.current = view;
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  // H298: the frame the plan stands in (the picked roof, or the plain base when there are storeys and no site), the
  // storeys, the storey selected, the 2D to 3D move of the storeys (0 in the 2D stack, 1 on the building)
  const frameRef = useRef<{ anchor: XZ; bearingDeg: number; roofHeight: number } | null>(null);
  frameRef.current = picked ? { anchor: picked.anchor, bearingDeg: picked.bearingDeg, roofHeight: picked.roofHeight } : built ? PLAIN : null;
  const builtRef = useRef(built);
  builtRef.current = built;
  const storeyRef = useRef(storey);
  storeyRef.current = storey;
  const spread = useRef(0);
  const landRef = useRef<ViewerTransform | null>(null);

  /** The perspective pose that frames the plan like the orthographic camera, looking straight down. */
  const topPose = () => {
    const p = frameRef.current!;
    const o = orthoFor(landRef.current ?? viewRef.current, size.width, size.height, p.anchor, p.bearingDeg, p.roofHeight);
    const dist = o.top / Math.tan((TOP_FOV * Math.PI) / 360);
    const target = new THREE.Vector3(...o.target);
    return { pos: target.clone().add(new THREE.Vector3(0, dist, 0)), target, up: new THREE.Vector3(...o.up), fov: TOP_FOV, o };
  };
  const toOrtho = () => {
    const p = frameRef.current!;
    const o = orthoFor(landRef.current ?? viewRef.current, size.width, size.height, p.anchor, p.bearingDeg, p.roofHeight);
    Object.assign(ortho, { left: o.left, right: o.right, top: o.top, bottom: o.bottom, near: o.near, far: o.far, zoom: 1 });
    ortho.position.set(...o.position);
    ortho.up.set(...o.up);
    ortho.lookAt(new THREE.Vector3(...o.target));
    ortho.updateProjectionMatrix();
    set({ camera: ortho as unknown as THREE.PerspectiveCamera });
  };
  const toPersp = () => set({ camera: persp });
  const orbitPose = () => ({ pos: memory.pos.clone(), target: memory.target.clone(), up: new THREE.Vector3(0, 1, 0), fov: FOV });
  /** The orbit that shows buildings in their city (H290): looking at them from the direction of the last orbit, a
   *  little from above, far enough to see the street around them. */
  const buildingPose = (ids: string[]) => {
    const ms = meshesOf(ids);
    if (!ms.length) return orbitPose();
    const box = new THREE.Box3();
    ms.forEach((m) => box.expandByObject(m));
    const c = box.getCenter(new THREE.Vector3());
    const sz = box.getSize(new THREE.Vector3());
    const target = new THREE.Vector3(c.x, sz.y * 0.4, c.z);
    const d = memory.pos.clone().sub(memory.target);
    const flat = Math.hypot(d.x, d.z) || 1;
    const az = Math.atan2(d.z, d.x);
    const el = THREE.MathUtils.clamp(Math.atan2(d.y, flat), THREE.MathUtils.degToRad(28), THREE.MathUtils.degToRad(55));
    const r = Math.hypot(sz.x, sz.y, sz.z) / 2;
    const dist = THREE.MathUtils.clamp((r / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 2 + 40, 90, 480);
    const pos = target.clone().add(new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(dist));
    return { pos, target, up: new THREE.Vector3(0, 1, 0), fov: FOV };
  };
  /** H298: the orbit aimed at the storey selected (or the middle of the building), from the last orbit's direction,
   *  far enough to see the whole building. */
  const storeyPose = () => {
    const b = builtRef.current!;
    const f = frameRef.current!;
    const [x0, z0, x1, z1] = b.box;
    const c = planToScene((x0 + x1) / 2, (z0 + z1) / 2, f.anchor, f.bearingDeg);
    const n = b.storeys.length;
    const s = storeyRef.current;
    const target = new THREE.Vector3(c.x, f.roofHeight + (s === null ? (n * b.h) / 2 : (s + 0.5) * b.h), c.z);
    const d = memory.pos.clone().sub(memory.target);
    const flat = Math.hypot(d.x, d.z) || 1;
    const az = Math.atan2(d.z, d.x);
    const el = THREE.MathUtils.clamp(Math.atan2(d.y, flat), THREE.MathUtils.degToRad(24), THREE.MathUtils.degToRad(50));
    const r = Math.hypot(x1 - x0, z1 - z0, n * b.h) / 2;
    const dist = THREE.MathUtils.clamp((r / Math.sin(THREE.MathUtils.degToRad(FOV / 2))) * 1.1, 25, 480);
    const pos = target.clone().add(new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(dist));
    return { pos, target, up: new THREE.Vector3(0, 1, 0), fov: FOV };
  };
  /** H298: the 2D view on the way back: the selected storey's place in the stack, at the same scale (none selected:
   *  the view as it is). */
  const landing = (): ViewerTransform | null => {
    const b = builtRef.current;
    const s = storeyRef.current;
    if (!b || s === null || !b.storeys[s]) return null;
    const [x0, z0, x1, z1] = b.storeys[s].box;
    return { ...viewRef.current, centerX: (x0 + x1) / 2, centerY: (z0 + z1) / 2 + b.storeys[s].dy };
  };
  const flyToPoint = (x: number, z: number) => {
    if (stage.current !== "3d") return;
    busy.current = true;
    if (controls.current) controls.current.enabled = false;
    const target = new THREE.Vector3(x, 6, z);
    const d = memory.pos.clone().sub(memory.target).setLength(160);
    anim.current = { kind: "fly", t: 0, from: livePose(), to: { pos: target.clone().add(d), target, up: new THREE.Vector3(0, 1, 0), fov: FOV } };
    invalidate();
  };
  const flyTo = (ids: string[]) => {
    if (stage.current !== "3d") return;
    busy.current = true;
    if (controls.current) controls.current.enabled = false;
    anim.current = { kind: "fly", t: 0, from: livePose(), to: buildingPose(ids) };
    invalidate();
  };
  const livePose = () => ({ pos: persp.position.clone(), target: (controls.current?.target ?? memory.target).clone(), up: persp.up.clone(), fov: persp.fov });

  // H356: a handle for the proof's screenshots (the same camera for every style): set or read the orbit, change the look
  useEffect(() => {
    const w = window as unknown as { __site3d?: unknown };
    w.__site3d = {
      pose: (p: [number, number, number], t: [number, number, number]) => {
        if (!controls.current || stage.current !== "3d") return false;
        persp.position.set(...p); controls.current.target.set(...t); controls.current.update();
        memory.pos.copy(persp.position); memory.target.copy(controls.current.target);
        invalidate();
        return true;
      },
      get: () => ({ pos: persp.position.toArray(), target: (controls.current?.target ?? memory.target).toArray(), stage: stage.current, grounds: [...grounds.current.values()].filter((g) => g.d).length }),
      look: (p: Partial<Look3dPick>) => setLook3d(p),
      pick: () => ({ c: U.uPickC.value.toArray(), r: U.uPickR.value }),
      // what one picture draws, and its time on the graphics card (`n` pictures drawn one after the other, waited for)
      bench: (n = 60) => {
        const st = root();
        st.gl.info.autoReset = false; st.gl.info.reset();
        st.gl.render(st.scene, st.camera);
        const one = { calls: st.gl.info.render.calls, triangles: st.gl.info.render.triangles, lines: st.gl.info.render.lines, geometries: st.gl.info.memory.geometries };
        const c = st.gl.getContext();
        c.finish();
        const t0 = performance.now();
        for (let i = 0; i < n; i++) st.gl.render(st.scene, st.camera);
        c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, new Uint8Array(4));
        const ms = (performance.now() - t0) / n;
        st.gl.info.autoReset = true;
        let trees = 0, buildings = 0, edges = 0, ground = 0;
        st.scene.traverse((o) => {
          if (o.name === "tree:crown" || o.name === "tree:cut") trees += (o as THREE.InstancedMesh).count;
          else if (o.name.startsWith("tree:")) return;
          else if ((o as THREE.LineSegments).isLineSegments && o.parent && (o.parent as THREE.Mesh).isMesh) edges += ((o as THREE.LineSegments).geometry.attributes.position.count / 2);
          else if ((o as THREE.Mesh).isMesh && o.name.startsWith("ground:")) ground += ((o as THREE.Mesh).geometry.attributes.position.count / 3);
          else if ((o as THREE.Mesh).isMesh && o.name && !o.name.startsWith("cell:") && !(o as THREE.InstancedMesh).isInstancedMesh) buildings++;
        });
        return { ...one, ms, buildings, edges, groundTriangles: ground, crownInstances: trees, size: [st.size.width, st.size.height], dpr: st.gl.getPixelRatio(), stream: stream.stats() };
      },
      slow: (k: number) => { proof.slow = Math.max(1, k); },
      // H354: switch parts of the picture off and on to see what a picture costs (the proof's measures)
      vis: (o: { stream?: boolean; trees?: boolean; ground?: boolean; city?: boolean }) => {
        if (o.stream !== undefined) stream.root.visible = o.stream;
        if (o.city !== undefined) scene.visible = o.city;
        for (const v of grounds.current.values()) {
          if (o.trees !== undefined && v.trees) v.trees.visible = o.trees;
          if (o.ground !== undefined && v.g) v.g.visible = o.ground;
        }
        invalidate();
        return true;
      },
      canvases: () => document.querySelectorAll("canvas").length,
      // H370: where a building of the scene stands on the page (its box's outline, page pixels), the buildings nearest
      // the point looked at (for the proof's clicks), and how each is marked
      screen: (id: string) => {
        const ms = meshesOf([id]);
        if (!ms.length) return null;
        const st = root(), box = new THREE.Box3();
        ms.forEach((m) => box.expandByObject(m));
        const pts: { x: number; y: number; z: number }[] = [];
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const v = new THREE.Vector3(x, y, z).project(st.camera); pts.push({ x: v.x, y: v.y, z: v.z }); }
        const r = screenBox(pts, st.size.width, st.size.height);
        const c = st.gl.domElement.getBoundingClientRect();
        const top = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).project(st.camera);
        return r ? { x0: r.x0 + c.left, y0: r.y0 + c.top, x1: r.x1 + c.left, y1: r.y1 + c.top, roof: { x: ((top.x + 1) / 2) * st.size.width + c.left, y: ((1 - top.y) / 2) * st.size.height + c.top } } : null;
      },
      near: (n = 12) => {
        const t = controls.current?.target ?? memory.target;
        const out: { id: string; d: number }[] = [];
        const v = new THREE.Vector3();
        scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.name) return; new THREE.Box3().setFromObject(m).getCenter(v); out.push({ id: m.name, d: Math.hypot(v.x - t.x, v.z - t.z) }); });
        return out.sort((a, b) => a.d - b.d).slice(0, n).map((x) => x.id);
      },
      marks: () => {
        const out: Record<string, string> = {};
        scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.name) return; const k = m.material === mats.picked ? "picked" : m.material === mats.picking ? "picking" : m.material === mats.refused ? "refused" : (m.userData.edges as THREE.LineSegments | undefined)?.material === mats.edgeCurrent ? "current" : ""; if (k) out[m.name] = k; });
        return out;
      },
      groundNear: (x: number, z: number, r = 600) => [...grounds.current.values()].filter((g) => g.d && Math.hypot(g.d.x - x, g.d.z - z) < r).length,
      // H354: the streamed city (cells shown, triangles, what is still asked for) and the ground boxes loaded
      stream: () => ({ ...stream.stats(), grounds: [...grounds.current.values()].filter((g) => g.d).length, stage: stage.current, busy: busy.current, target: (controls.current?.target ?? memory.target).toArray(), selected: selRef.current }),
      // H354: a flight of the point looked at along `path` (scene x, z) in `seconds`, the camera kept at its offset;
      // resolves with the frame times measured (every frame is drawn: the frame loop is asked for each one)
      fly: (path: [number, number][], seconds: number) => new Promise((resolve) => {
        if (!controls.current || stage.current !== "3d" || path.length < 2) { resolve(null); return; }
        const off = persp.position.clone().sub(controls.current.target);
        const lens = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
        const total = lens.reduce((a, b) => a + b, 0);
        const times: number[] = [];
        let t0 = 0, last = 0;
        const step = (now: number) => {
          if (!t0) { t0 = now; last = now; } else { times.push(now - last); last = now; }
          const u = Math.min(1, (now - t0) / (seconds * 1000));
          let s = u * total, k = 0;
          while (k < lens.length - 1 && s > lens[k]) { s -= lens[k]; k++; }
          const f = lens[k] ? Math.min(1, s / lens[k]) : 1;
          const x = path[k][0] + (path[k + 1][0] - path[k][0]) * f, z = path[k][1] + (path[k + 1][1] - path[k][1]) * f;
          controls.current!.target.set(x, controls.current!.target.y, z);
          persp.position.copy(controls.current!.target).add(off);
          controls.current!.update();
          invalidate();
          if (u < 1) requestAnimationFrame(step);
          else {
            const sorted = [...times].sort((a, b) => a - b);
            const mean = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
            resolve({ frames: times.length, seconds: (last - t0) / 1000, fps: 1000 / mean, p50: sorted[Math.floor(sorted.length * 0.5)], p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted[sorted.length - 1], over33: times.filter((t) => t > 33.4).length, over50: times.filter((t) => t > 50).length, stream: stream.stats() });
          }
        };
        requestAnimationFrame(step);
      }),
      // the catalogue of crowns (IN131): one tree of every form in a row from (x, z), drawn as the trees are
      catalogue: (x: number, z: number) => {
        groundRoot.children.filter((o) => o.name === "tree:catalogue").forEach((o) => groundRoot.remove(o));
        groundRoot.add(catalogueRow(x, z, mats.trees));
        invalidate();
        return true;
      },
      // whether the building in use is seen from p (the first building on the line of sight is it)
      sees: (p: [number, number, number], t: [number, number, number]) => {
        const o = new THREE.Vector3(...p), d = new THREE.Vector3(...t).sub(o).normalize();
        const hit = new THREE.Raycaster(o, d, 0.1, 2000).intersectObject(scene, true).find((h) => (h.object as THREE.Mesh).isMesh);
        return !!hit && !!pickedRef.current?.buildings.includes(hit.object.name);
      },
    };
    return () => { delete w.__site3d; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  director.current = {
    // the layer has faded in over the plan: rise from the plan to the orbit
    faded: () => {
      if (!frameRef.current) { stage.current = "3d"; spread.current = 1; busy.current = false; if (controls.current) controls.current.enabled = true; arrived3d(); invalidate(); return; }
      const top = topPose();
      persp.position.copy(top.pos); persp.up.copy(top.up); persp.fov = TOP_FOV; persp.lookAt(top.target); persp.updateProjectionMatrix();
      toPersp();
      anim.current = { kind: "up", t: 0, from: { pos: top.pos, target: top.target, up: top.up, fov: TOP_FOV }, to: builtRef.current ? storeyPose() : buildingPose(pickedRef.current?.buildings ?? []) };
      invalidate();
    },
  };

  useLayoutEffect(() => {
    toPersp();
    applyFade();
    if (controls.current) { controls.current.target.copy(memory.target); controls.current.update(); }
    ctl.loaded();
    // once, on mount
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a change of the view asked for starts a turn
  useEffect(() => {
    if (want === wantRef.current) return;
    wantRef.current = want;
    busy.current = true;
    if (controls.current) controls.current.enabled = false;
    setHovered(null);
    if (want === "2d") {
      stage.current = "moving";
      if (frameRef.current) {
        landRef.current = landing();
        const top = topPose();
        anim.current = { kind: "down", t: 0, from: livePose(), to: { pos: top.pos, target: top.target, up: top.up, fov: TOP_FOV } };
        invalidate();
      } else ctl.fadeOut();
    } else {
      ctl.show();
      fade.current = pickedRef.current ? 0 : 1;
      applyFade();
      landRef.current = null;
      spread.current = 0;
      if (frameRef.current) toOrtho(); else toPersp();
      invalidate();
      requestAnimationFrame(() => ctl.fadeIn());
    }
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps

  const plainBase = !picked && !!built;
  const TA = useMemo(() => new THREE.Vector3(), []), TB = useMemo(() => new THREE.Vector3(), []), TC = useMemo(() => new THREE.Vector3(), []), LT = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const aspect = size.width / Math.max(1, size.height);
    if (Math.abs(persp.aspect - aspect) > 1e-9) { persp.aspect = aspect; persp.updateProjectionMatrix(); }
    // H356: the step back and the cut-away ease in and out (0.4 s); the fog stays around the point the view looks at
    const ease1 = (u: { value: number }, to: number) => {
      if (Math.abs(u.value - to) < 1e-3) { u.value = to; return; }
      u.value += Math.sign(to - u.value) * Math.min(Math.abs(to - u.value), Math.min(dt, 0.05) / 0.4);
      invalidate();
    };
    ease1(U.uBack, backTo.current);
    ease1(U.uCut, cutTo.current);
    gl.getDrawingBufferSize(mats.trees.hull.uniforms.uRes.value);
    const look = anim.current ? LT : controls.current?.target ?? memory.target;
    U.uFogC.value.set(look.x, look.z);
    // H354: the streamed city follows the point looked at (during a flight, the place it flies to)
    const goal = anim.current ? anim.current.to.target : look;
    stream.update(goal.x, goal.z);
    const rs = rest.current;
    if (Math.hypot(rs.x - goal.x, rs.z - goal.z) > 1 || !Number.isFinite(rs.x)) { rs.x = goal.x; rs.z = goal.z; rs.t = performance.now(); }
    const a = anim.current;
    if (!a) {
      if (stage.current === "3d" && controls.current) { memory.pos.copy(persp.position); memory.target.copy(controls.current.target); }
      return;
    }
    a.t = Math.min(1, a.t + Math.min(dt, 0.05) / (TURN_S * proof.slow));
    const e = ease(a.t);
    // direction and framing scale (distance x tan(fov / 2)) are interpolated, so the picture does not balloon
    const fov = THREE.MathUtils.lerp(a.from.fov, a.to.fov, e);
    LT.lerpVectors(a.from.target, a.to.target, e);
    persp.up.lerpVectors(a.from.up, a.to.up, e).normalize();
    const fd = TA.subVectors(a.from.pos, a.from.target); const fl = fd.length() || 1; fd.divideScalar(fl);
    const td = TB.subVectors(a.to.pos, a.to.target); const tl = td.length() || 1; td.divideScalar(tl);
    const fs = fl * Math.tan(THREE.MathUtils.degToRad(a.from.fov) / 2), ts = tl * Math.tan(THREE.MathUtils.degToRad(a.to.fov) / 2);
    const dir = TC.copy(fd).lerp(td, e).normalize();
    const dist = THREE.MathUtils.lerp(fs, ts, e) / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    persp.fov = fov;
    persp.position.copy(LT).addScaledVector(dir, dist);
    persp.updateProjectionMatrix();
    persp.lookAt(LT);
    fade.current = a.kind === "down" ? 1 - e : a.kind === "fly" ? 1 : e;
    if (a.kind !== "fly") spread.current = a.kind === "down" ? 1 - e : e;
    applyFade();
    invalidate();
    if (a.t < 1) return;
    anim.current = null;
    if (a.kind === "down") {
      toOrtho();          // the plan's own camera: the same pixels as her canvas
      if (landRef.current) props.onLand?.(landRef.current);   // the plan shows the storey selected where it lies
      invalidate();
      requestAnimationFrame(() => ctl.fadeOut());
    } else {
      persp.up.set(0, 1, 0);
      if (controls.current) { controls.current.target.copy(a.to.target); controls.current.enabled = true; controls.current.update(); }
      stage.current = "3d";
      busy.current = false;
      arrived3d();
    }
  });

  return (
    <>
      <OrbitControls ref={controls as never} camera={persp} makeDefault minDistance={20} maxDistance={600} maxPolarAngle={Math.PI * 0.49} />
      <ambientLight intensity={0.55} />
      <hemisphereLight args={["#f3ead9", "#b9b09c", 0.55]} />
      <directionalLight position={[50, 95, 70]} intensity={1.2} />
      {/* H356: the scene's background and the ground (the 2D map's layers and the trees), drawn first */}
      <primitive object={sceneBg} attach="background" />
      <primitive object={base} onClick={onGround} visible={!plainBase} />
      <primitive object={groundRoot} visible={!plainBase} />
      <primitive object={stream.root} visible={!plainBase} />
      {plainBase && (
        <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} receiveShadow>
          <circleGeometry args={[220, 64]} />
          <meshStandardMaterial color="#E6E0D4" roughness={1} metalness={0} />
        </mesh>
      )}
      {built && frameRef.current && props.storeys && (
        <Storeys3D built={built} frame={{ anchor: frameRef.current.anchor, bearingDeg: frameRef.current.bearingDeg, baseY: frameRef.current.roofHeight + 0.02 } satisfies StoreysFrame} spread={spread} sel={storey} data={props.storeys} busy={busy} onStorey={onStorey} />
      )}
      <group onPointerMove={onMove} onPointerOut={() => hovered && setHovered(null)} onClick={onClick} visible={!plainBase}>
        <primitive object={scene} />
      </group>
      {phase === "grid" && geo && (
        <mesh position={[0, geo.height, 0]} rotation-x={-Math.PI / 2} onPointerMove={onPlaneMove} onClick={onPlaneClick}>
          <planeGeometry args={[800, 800]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {gridGeo && (
        <group>
          <lineSegments geometry={gridGeo.minor} renderOrder={5}>
            <lineBasicMaterial color={clay} transparent opacity={0.5} depthTest={false} depthWrite={false} toneMapped={false} />
          </lineSegments>
          <lineSegments geometry={gridGeo.major} renderOrder={6}>
            <lineBasicMaterial color={clay} transparent opacity={0.95} depthTest={false} depthWrite={false} toneMapped={false} />
          </lineSegments>
        </group>
      )}
      {phase === "grid" && geo && anchor && dirEnd && (
        <Line points={[[anchor.x, geo.height + 0.05, anchor.z], [dirEnd.x, geo.height + 0.05, dirEnd.z]]} color={clay} lineWidth={2} depthTest={false} renderOrder={7} />
      )}
      {phase === "grid" && geo && (anchor ?? dirEnd) && (
        <mesh position={[(anchor ?? dirEnd)!.x, geo.height + 0.06, (anchor ?? dirEnd)!.z]} renderOrder={8}>
          <sphereGeometry args={[0.5, 16, 16]} />
          <meshBasicMaterial color={clay} depthTest={false} />
        </mesh>
      )}
      {!built && sized?.d && sized.g && geo && selected.length > 0 && phase === "pick" && (mode === "search" || (want === "3d" && picked)) && <Dims3d d={sized.d} g={sized.g} y={geo.height + 0.08} />}
      {showCurrent && currentAt && <Html position={currentAt} center zIndexRange={[3, 0]} className="ss-current">current building</Html>}
      {/* the roof's outline and her outline on the building in use; not while it only wears its calm mark (H370: the
          building picked is the only orange one) */}
      {!built && !showCurrent && lines.map((l, i) => (
        <Line key={i} points={l.pts} color={l.color} lineWidth={l.w} depthTest={false} renderOrder={9} toneMapped={false} />
      ))}
    </>
  );
}
