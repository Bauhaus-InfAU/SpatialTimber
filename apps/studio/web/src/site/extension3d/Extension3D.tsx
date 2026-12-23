// The storeys on the roof in style A "Cardboard" (ui's EXTENSION_3D; build.ts, colours.ts), the extension's 3D view, after
// the old demonstrator's semi-transparent style. It keeps Storeys3D's behaviour: the 2D to 3D move (`spread`), the floor
// selector, a click selects a storey, then an apartment or a room. A storey picked: only that storey is drawn, else all of
// them, a selection hides none. Apartments selected: the selected apartments at the plan's detail (detail.ts: walls by kind with
// cut tops, windows, doors, the floor in the room colours, the furniture; no ceiling), the others there ghosts
// (faces near transparent, their outline kept); a room selected is outlined in clay all round. Every apartment carries
// the same white dashed outline. By default the apartments in their type colours; a measure shown overrides the colours
// (ghosts stay ghosts); a missing apartment or value is no face but a hatch that drifts slowly (standing still under
// prefers-reduced-motion). Flat colours under the city's flat light, no shadows.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import * as THREE from "three";
import { EXTENSION_3D, SITE_3D, Tip3D, UTIL_OVER, WALL_M, utilColour3D } from "@spatialtimber/ui";
import type { BuiltStoreys } from "../storeys";
import { frameAngle } from "../storeys";
import type { StoreysData } from "../storeysData";
import type { StoreysFrame } from "../Storeys3D";
import { pick } from "../../studio/context";
import { useThemeName } from "../GroundMap";
import { palette } from "../look3d";
import type { Paint } from "../../studio/perfBrush";
import { overlayLineNow, shownLine, subscribeOverlayLine } from "../../ui/usePerfOverlay";
import { litNow } from "../../studio/perfBrush";
import { complyPaint } from "../../studio/complyMarks";
import { complyNow, shownNow, subscribeComply } from "../../ui/useComplyOverlay";
import { onStructure, structureNow } from "../../parts/structureLayer";
import { buildExtension, EXT_M, Writer, storeysShown, wallSlabs } from "./build";
import { firstSolid, hitAlong, isClick, pickSlab, tipOf } from "./hover";
import type { See } from "./hover";
import { colours, dashColour, unitAt } from "./colours";
import { fails3d } from "./failTags";
import { FailTags3D } from "./FailTags3D";
import { buildDetail, detailedOf, previewColours, previewOf, wallsOf } from "./detail";
import type { DetailStorey } from "./detail";
import { textsIn, useLang } from "@spatialtimber/ui/lang";
import { SITE } from "../../texts/site";

/** how often the missing hatch's drift is drawn (ms): slow, so a few frames a second more than suffice */
const HATCH_MS = 50;
const noRaycast = () => undefined;

/** The measure shown, as the plan's paint (ui/MeasurePaint.tsx paintNow), Daylight included: the plan draws Daylight as
 *  its own field of cells, which the boxes in 3D have not, so here its rooms take their values on the ramp. */
function paint3d(): Paint | null {
  const s = overlayLineNow();
  const p = s.paint;
  return p && shownLine(s) === p.line ? p : null;
}

/** A compliance table of the chat shown on the plan (ui/useComplyOverlay.ts), as a paint: every apartment the checks
 *  measured one unit, the failing ones at the ramp's poor end, each with its reasons for the hover label. Kept per
 *  state of the store, so the view builds its colours once. */
let complyKept: { cards: unknown; on: number | null; rule: string | null; paint: Paint | null } = { cards: null, on: null, rule: null, paint: null };
function complyPaint3d(): Paint | null {
  const s = complyNow();
  if (complyKept.cards !== s.cards || complyKept.on !== s.on || complyKept.rule !== s.rule) {
    const shown = shownNow(s);
    complyKept = { cards: s.cards, on: s.on, rule: s.rule, paint: shown ? complyPaint(shown) : null };
  }
  return complyKept.paint;
}

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The missing hatch: no fill, 45 degree lines on every face of the box (`missingHatch`, metres), drifting `uDrift`
 *  metres across the lines. The stripes run on the storey's own frame, so every face of a box is hatched alike. */
function hatchMaterial(col: string, a: number, fill: number, pitch: number, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(col) }, uA: { value: a }, uFill: { value: fill }, uPitch: { value: pitch }, uWidth: { value: width }, uDrift: { value: 0 } },
    vertexShader: /* glsl, not-text: shader source */ `varying vec3 vP;
      void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl, not-text: shader source */ `uniform vec3 uC; uniform float uA; uniform float uFill; uniform float uPitch; uniform float uWidth; uniform float uDrift;
      varying vec3 vP;
      void main() {
        float s = (vP.x + vP.y + vP.z) * 0.70710678 - uDrift;
        float f = s / uPitch;
        float d = abs(fract(f) - 0.5) * uPitch;            // metres from the middle between two lines
        float aa = fwidth(s) * 0.75;
        float on = smoothstep(0.5 * uPitch - 0.5 * uWidth - aa, 0.5 * uPitch - 0.5 * uWidth + aa, d);
        float alpha = mix(uFill, uA, on);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uC, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** The still hatch over an apartment without an interior (EXTENSION_3D unfurnished): lines only, at `angleDeg` to the
 *  plan's x axis, one every `spacingM` metres, `widthM` wide, in each vertex's colour (unfurnished3D of the face's, build.ts)
 *  at `a`. On a top face the lines lie exactly as in the plan; on a side they climb at 45 degrees. Never moves. */
function stillHatchMaterial(a: number, angleDeg: number, pitch: number, width: number): THREE.ShaderMaterial {
  const r = (angleDeg * Math.PI) / 180;
  return new THREE.ShaderMaterial({
    uniforms: { uA: { value: a }, uS: { value: Math.sin(r) }, uC: { value: Math.cos(r) }, uPitch: { value: pitch }, uWidth: { value: width } },
    vertexColors: true,
    vertexShader: /* glsl, not-text: shader source */ `varying vec3 vP; varying vec3 vCol;
      void main() { vP = position; vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl, not-text: shader source */ `uniform float uA; uniform float uS; uniform float uC; uniform float uPitch; uniform float uWidth;
      varying vec3 vP; varying vec3 vCol;
      void main() {
        float s = -vP.x * uS + vP.z * uC + vP.y;
        float d = abs(fract(s / uPitch) - 0.5) * uPitch;   // metres from the middle between two lines
        float aa = fwidth(s) * 0.75;
        float on = smoothstep(0.5 * uPitch - 0.5 * uWidth - aa, 0.5 * uPitch - 0.5 * uWidth + aa, d);
        if (on < 0.01) discard;
        gl_FragColor = vec4(vCol, uA * on);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** A hatched top (the plan's CLT): each vertex's colour as the ground, 45 degree lines in `line` every `pitch` metres,
 *  `width` wide, in plan (x, z). Opaque, still. */
/** The CLT tops' hatch (ui's EXTENSION_3D level3.cut.hatch, as the plan's): lines at `angleDeg` to the plan's x axis over
 *  the top's own colour, a line every `pitchPx` on screen but never closer than `pitchMinM`: the pitch steps by
 *  doubling (every other line drops out), so the lines never swim as the camera moves. */
function planHatchMaterial(line: string, angleDeg: number, pitchPx: number, pitchMinM: number, widthPx = 1): THREE.ShaderMaterial {
  const r = (angleDeg * Math.PI) / 180;
  return new THREE.ShaderMaterial({
    uniforms: { uL: { value: new THREE.Color(line) }, uS: { value: Math.sin(r) }, uC: { value: Math.cos(r) }, uPx: { value: pitchPx }, uMin: { value: pitchMinM }, uW: { value: widthPx } },
    vertexColors: true,
    vertexShader: /* glsl, not-text: shader source */ `varying vec3 vP; varying vec3 vCol;
      void main() { vP = position; vCol = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl, not-text: shader source */ `uniform vec3 uL; uniform float uS; uniform float uC; uniform float uPx; uniform float uMin; uniform float uW;
      varying vec3 vP; varying vec3 vCol;
      void main() {
        float s = vP.z * uC - vP.x * uS;
        float mpp = max(fwidth(s), 1e-7);
        float k = max(0.0, ceil(log2(uPx * mpp / uMin)));
        float P = uMin * exp2(k);
        float d = abs(fract(s / P + 0.5) - 0.5) * P / mpp;
        float on = 1.0 - smoothstep(0.5 * uW - 0.5, 0.5 * uW + 0.5, d);
        gl_FragColor = vec4(mix(vCol, uL, on), 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

export function Extension3D({ built, frame, spread, sel, data, busy }: {
  built: BuiltStoreys;
  frame: StoreysFrame;
  spread: { current: number };
  sel: number | null;
  data: StoreysData;
  busy: { current: boolean };
  /** picks a storey alone; the Cardboard view leaves that to the picker on the left (Storeys3D's look before it uses it) */
  onStorey: (i: number) => void;
}): ReactElement {
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const dark = useThemeName() !== "light";
  // the measure shown: the panel's paint (re-read on every change of the overlay line)
  const measurePaint = useSyncExternalStore(subscribeOverlayLine, paint3d, paint3d);
  // without a measure: the compliance table shown, the apartments tinted as a measure tints them
  const analysisPaint = useSyncExternalStore(subscribeComply, complyPaint3d, complyPaint3d);
  const paint = measurePaint ?? analysisPaint;
  // the units the panel lights (a band hovered or held, the brush): the measure's other values dimmed
  const overlay = useSyncExternalStore(subscribeOverlayLine, overlayLineNow, overlayLineNow);
  // (without a measure: the apartments of a type pointed at in Program fit, the other types dimmed)
  const lit = useMemo(() => litNow(overlay.preview, overlay.brushUnits, overlay.lit), [overlay]);
  // the Walls utilisation the panel's switch shows: the carrying walls as slabs, the rooms ghosts under them
  const structure = useSyncExternalStore(onStructure, structureNow, structureNow);
  // Material kept on the Performance panel (not with the utilisation): the same slabs, the walls taken out in clay and
  // the walls kept in the theme's ink; the slab's `util` then only tells the two apart (1 taken out, 0 kept)
  const material = !!structure.material && !structure.util;
  const walls = (structure.util || material) && built.loads.some((l) => l.length > 0);
  const typeOf = useMemo(() => {
    const m = new Map<string, string>();
    data.model.layouts.forEach((l) => l.units.forEach((u) => {
      const a = data.model.apartments.find((x) => x.floor === l.floor && x.unitId === u.id);
      if (a) m.set(a.id, u.color);
    }));
    return (apt: string) => m.get(apt) ?? null;
  }, [data.model]);
  const C = useMemo(() => colours({ dark, typeOf, selection: data.selection, paint, lit, walls }), [dark, typeOf, data.selection, paint, lit, walls]);
  // the apartments that do not comply carry the plan's tag, always on, while no measure and no walls analysis is on the
  // model (as the plan's mark gives way to them)
  const lang = useLang();
  const tagged = !paint && !walls;
  const failItems = useMemo(
    () => (tagged ? fails3d(data, built.h) : []),
    [tagged, data.fails, data.model, data.floors, data.selection, built.h, lang], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const side = palette("A", dark).side;
  // context K3 (EXTENSION_3D context): while apartments are selected (and the walls' utilisation is not shown) the rest
  // steps back behind the detail; the full view keeps the bold dash
  const k3 = data.selection.length > 0 && !walls;
  // the hover (set by the pointer below): what lights up, baked into the faces' colours
  const [hover, setHover] = useState<{ i: number; apt: string; room: string | null; wall?: number; at: [number, number, number] } | null>(null);
  const hoverApt = hover && hover.wall === undefined ? hover.apt : null, hoverRoom = hover?.room ?? null;
  // the selected apartments with an interior: drawn at the plan's detail (detail.ts) instead of their room boxes
  const detailed = useMemo(() => detailedOf(data, walls), [data, walls]);
  // the hover preview (context K3): another apartment under the pointer shown at the same detail until the pointer
  // leaves it (detail.ts previewOf); its own boxes and line give way to it as the selected apartment's do
  const preview = previewOf(data, k3, hoverApt, detailed);
  const drawnDetail = useMemo(() => (preview ? new Set([...detailed, preview]) : detailed), [detailed, preview]);
  const ext3d = useMemo(() => buildExtension(data, C, built.h, side, hoverApt ? { apt: hoverApt, room: hoverRoom } : null, drawnDetail), [data, C, built.h, side, hoverApt, hoverRoom, drawnDetail]);
  const detail = useMemo(() => {
    if (!detailed.size) return [];
    return ext3d.storeys.map((_, fi) => detailGeo(buildDetail(data, fi, detailed, C, built.h, side, hoverApt ? { apt: hoverApt, room: hoverRoom } : null)));
  }, [detailed, ext3d, data, C, built.h, side, hoverApt, hoverRoom]);
  useEffect(() => () => detail.forEach(disposeDetail), [detail]);
  // the previews built once per apartment while the data, the colours and the selection stay (no rebuild per move)
  const previews = useMemo(() => new Map<string, { fi: number; geo: ReturnType<typeof detailGeo> }>(), [data, C, built.h, side, detailed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => previews.forEach((x) => disposeDetail(x.geo)), [previews]);
  const pv = useMemo(() => {
    if (!preview) return null;
    let x = previews.get(preview);
    if (!x) {
      const a = data.model.apartments.find((q) => q.id === preview);
      const fi = a ? data.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
      const withIt = colours({ dark, typeOf, selection: [...data.selection, { apartment: preview, room: null, design: null }], paint, lit, walls });
      x = { fi, geo: fi >= 0 ? detailGeo(buildDetail(data, fi, new Set([preview]), previewColours(C, withIt), built.h, side)) : null };
      previews.set(preview, x);
    }
    return x;
  }, [preview, previews]); // eslint-disable-line react-hooks/exhaustive-deps
  const geos = useMemo(() => ext3d.storeys.map((s) => {
    const mk = (pos: Float32Array, col?: Float32Array) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      if (col) g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.computeBoundingSphere();
      return g;
    };
    return {
      solid: mk(s.solid.positions, s.solid.colors),
      faded: s.faded.positions.length ? mk(s.faded.positions, s.faded.colors) : null,
      dim: s.dim.positions.length ? mk(s.dim.positions, s.dim.colors) : null,
      shaft: s.shaft.positions.length ? mk(s.shaft.positions, s.shaft.colors) : null,
      missing: s.missing.length ? mk(s.missing) : null,
      hatch: s.hatch.positions.length ? mk(s.hatch.positions, s.hatch.colors) : null,
      hatchGhost: s.hatchGhost.positions.length ? mk(s.hatchGhost.positions, s.hatchGhost.colors) : null,
      lines: mk(s.lines.positions, s.lines.colors),
      fadedLines: s.fadedLines.positions.length ? mk(s.fadedLines.positions, s.fadedLines.colors) : null,
      coreFaces: s.coreFaces.positions.length ? mk(s.coreFaces.positions, s.coreFaces.colors) : null,
    };
  }), [ext3d]);
  useEffect(() => () => geos.forEach((g) => Object.values(g).forEach((x) => x?.dispose())), [geos]);
  const T = C.T;
  const H = EXTENSION_3D.missingHatch;
  const mats = useMemo(() => ({
    solid: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    faded: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: walls ? T.analysis.roomsUnderWalls : k3 ? T.context.apartment.faceOpacity : T.ghost.faceOpacity, depthWrite: false }),
    // context K3: the core's clay faces see-through; the storeys below one receding mass
    core: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.context.core.faceOpacity, depthWrite: false }),
    below: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
    dim: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.analysis.dimOpacity, depthWrite: false }),
    shaft: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.core.shaftOpacity, depthWrite: false }),
    missing: hatchMaterial(T.missing.hatch, T.missing.hatchOpacity, T.missing.fillOpacity, H.pitchM, H.widthM),
    hatch: stillHatchMaterial(T.unfurnished.opacity, T.unfurnished.angleDeg, T.unfurnished.spacingM, T.unfurnished.widthM),
    hatchGhost: stillHatchMaterial(T.ghost.edgeOpacity, T.unfurnished.angleDeg, T.unfurnished.spacingM, T.unfurnished.widthM),
    line: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    fadedLine: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: T.ghost.edgeOpacity, depthWrite: false }),
    facade: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.analysis.facadeOpacity, depthWrite: false }),
    // the level 3 model (EXTENSION_3D level3): its faces pushed back a little so its lines on their edges win
    detail: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    glass: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.level3.glass.opacity, depthWrite: false }),
    hatched: planHatchMaterial(T.level3.cut.hatch.colour, T.level3.cut.hatch.angleDeg, T.level3.cut.hatch.pitchPx, T.level3.cut.hatch.pitchMinM),
    wash: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.level3.furniture.wash, depthWrite: false }),
  }), [T, H, walls, k3]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  // the hatch's drift: drawn a few times a second while a missing box is on screen (the canvas renders on demand)
  const anyMissing = geos.some((g) => !!g.missing);
  const still = useMemo(reducedMotion, []);
  useEffect(() => {
    if (!anyMissing || still) return;
    const t = window.setInterval(() => invalidate(), HATCH_MS);
    return () => window.clearInterval(t);
  }, [anyMissing, still, invalidate]);
  useFrame((st) => {
    mats.missing.uniforms.uDrift.value = still ? 0 : (st.clock.elapsedTime * H.driftMPerS) % (H.pitchM * 1000);
  });

  const groups = useRef<(THREE.Group | null)[]>([]);
  const n = ext3d.storeys.length;
  const place = () => {
    const k = spread.current;
    for (let i = 0; i < n; i++) {
      const g = groups.current[i];
      if (!g) continue;
      const dy = built.storeys[i]?.dy ?? 0;
      g.position.set(0, k * i * built.h, (1 - k) * dy);
    }
    // the mass of the storeys below stands from the ground to the lowest storey drawn, whatever the spread
    if (massRef.current) massRef.current.scale.y = Math.max(k, 1e-3);
  };
  const massRef = useRef<THREE.Group | null>(null);
  const last = useRef(spread.current);
  useFrame(() => {
    if (last.current !== spread.current) {
      last.current = spread.current;
      place();
      invalidate();
    }
  });

  // the storeys drawn: the one picked alone, else all, a selection hides none (build.ts storeysShown)
  const shown = useMemo(() => storeysShown(n, sel), [n, sel]);
  const lowest = Math.min(...shown);
  // context K3: the storeys below the lowest one drawn as one receding mass (the building's contour), its edges faint
  const mass = useMemo(() => {
    const contours = data.floors[0]?.input.contours ?? [];
    if (!k3 || lowest <= 0 || !contours.length) return null;
    const B = C.T.context.below;
    const y0 = -lowest * built.h, y1 = -0.004;
    const w = new Writer(side);
    w.prism(contours, y0, y1, B.side, false, B.top);
    const l = w.out();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(l.positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(l.colors, 3));
    g.computeBoundingSphere();
    const pts: [number, number, number][] = [];
    for (const r of contours) {
      const o = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
      o.forEach((p, i) => { const q = o[(i + 1) % o.length]; pts.push([p[0], y1, p[1]], [q[0], y1, q[1]], [p[0], y0, p[1]], [q[0], y0, q[1]], [p[0], y0, p[1]], [p[0], y1, p[1]]); });
    }
    return { geo: g, pts, edge: B.edge };
  }, [k3, lowest, data.floors, built.h, side, C.T]);
  useEffect(() => () => mass?.geo.dispose(), [mass]);
  useEffect(() => {
    place();
    invalidate();
  }, [geos, shown, frame.anchor.x, frame.anchor.z, frame.bearingDeg, frame.baseY]); // eslint-disable-line react-hooks/exhaustive-deps

  // a room selected: its box outlined in clay all round (top, corners, foot); a selected apartment is marked by being
  // the one drawn solid among ghosts, in the same white dash as every apartment
  const marks = useMemo(() => {
    const out = new Map<number, [number, number, number][]>();
    const layouts = data.model.layouts;
    for (const it of data.selection) {
      if (!it.room) continue;
      const a = data.model.apartments.find((x) => x.id === it.apartment);
      if (!a) continue;
      const fi = layouts.findIndex((l) => l.floor === a.floor);
      const room = data.model.shown[a.id]?.drawing?.rooms.find((r) => r.key === it.room?.key);
      if (!room || fi < 0) continue;
      const top = (ext3d.storeys[fi]?.top ?? built.h) + EXT_M.dashOver + 0.02, foot = EXT_M.card + 0.02;
      const list = out.get(fi) ?? [];
      for (const r of room.rings) {
        const o = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
        o.forEach((p, k) => {
          const q = o[(k + 1) % o.length];
          list.push([p[0], top, p[1]], [q[0], top, q[1]], [p[0], foot, p[1]], [q[0], foot, q[1]], [p[0], foot, p[1]], [p[0], top, p[1]]);
        });
      }
      out.set(fi, list);
    }
    return out;
  }, [data.selection, data.model, ext3d, built.h]);
  useEffect(() => invalidate(), [marks, mats, invalidate]);

  // the hover: an apartment under the cursor lights up (it can be picked); in a selected apartment its room does; a
  // label at the point says what it is (ui's Tip3D)
  // what the pointer's ray means: along it the first solid face (an apartment box, the selected apartment's walls and
  // floors at detail), seen through the ghosts while apartments are selected; a ghost only with nothing solid behind it
  // (hover.ts firstSolid, the same walk as the Walls analysis' slabs). One step along the ray into the box settles a hit
  // on its outline (hover.ts hitAlong). Hover and click use the same.
  const hitOf = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const x = firstSolid(e.intersections, (h) => ((h.object.userData as { see?: See }).see ?? null), (h) => (h.object.userData as { storey?: number }).storey ?? -1);
    const i = x ? (x.object.userData as { storey?: number }).storey ?? -1 : -1;
    const g = groups.current[i];
    if (!x || !g) return null;
    const p = g.worldToLocal(x.point.clone());
    const q = g.worldToLocal(x.point.clone().add(e.ray.direction));
    return { i, p, hit: hitAlong([p.x, p.y, p.z], [q.x - p.x, q.y - p.y, q.z - p.z], built.storeys[i]?.dy ?? 0, data.model) };
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (busy.current) return;
    e.stopPropagation();
    const h = hitOf(e);
    if (!h) return;
    const { i, p, hit } = h;
    if (!hit || walls) { if (hover) setHover(null); return; }
    const byRoom = C.mode === "measure" && !!paint?.units.some((u) => u.room !== null);
    const room = hit.room && (byRoom || data.selection.some((x) => x.apartment === hit.apartment)) ? hit.room.key : null;
    const same = hover && hover.i === i && hover.apt === hit.apartment && hover.room === room;
    if (same && Math.hypot(hover.at[0] - p.x, hover.at[1] - p.y, hover.at[2] - p.z) < 0.05) return;
    setHover({ i, apt: hit.apartment, room, at: [p.x, p.y, p.z] });
  };
  const onOut = () => setHover(null);
  useEffect(() => setHover(null), [data, C, shown]);
  // the carrying walls (Walls utilisation shown): per storey the slabs, the hovered one lit
  const slabs = useMemo(() => {
    if (!walls) return null;
    const contours = data.floors[0]?.input.contours ?? [];
    return built.loads.map((carrying, i) => {
      const ls = material ? [...carrying.map((w) => ({ ...w, util: 0 })), ...(built.light[i] ?? []).map((w) => ({ ...w, util: 1, kind: "interior" as const }))] : carrying;
      if (!ls.length) return null;
      const r = wallSlabs(ls, contours, ext3d.storeys[i]?.top ?? built.h, side, (u) => (material ? (u === 1 ? utilColour3D(0.95) : T.context.apartment.outline.colour) : structure.range && !(u >= structure.range[0] && u <= structure.range[1]) ? T.ghost.edge : u > 1 ? UTIL_OVER : utilColour3D(u)), WALL_M, T.hover, hover?.i === i && hover.wall !== undefined ? hover.wall : -1);
      const mk = (l: { positions: Float32Array; colors: Float32Array }) => {
        if (!l.positions.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(l.positions, 3));
        g.setAttribute("color", new THREE.BufferAttribute(l.colors, 3));
        g.computeBoundingSphere();
        return g;
      };
      // the inner and boundary walls solid, the facade's see-through (analysis.facadeOpacity)
      return { geo: mk(r.faces), facade: mk(r.facade), walls: r.walls, solidIdx: r.solidIdx, facadeIdx: r.facadeIdx };
    });
  }, [walls, material, built, data.floors, ext3d, side, T, hover?.i, hover?.wall, structure.range]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => slabs?.forEach((x) => { x?.geo?.dispose(); x?.facade?.dispose(); }), [slabs]);
  // the wall the ray means (hover.ts pickSlab): the first solid slab along it, seen through the see-through facade
  // slabs; a facade slab only with no solid wall behind it. Hover and click take the same.
  const wallAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const hits = e.intersections.map((x) => {
      const u = x.object.userData as { slab?: "facade" | "solid"; storey?: number };
      return { slab: u.slab ?? null, storey: u.storey ?? -1, faceIndex: x.faceIndex ?? -1, point: x.point };
    });
    const h = pickSlab(hits);
    const s = h ? slabs?.[h.storey] : null;
    const k = h && s ? (h.slab === "facade" ? s.facadeIdx : s.solidIdx)[Math.floor(h.faceIndex / 12)] ?? -1 : -1;
    return h && k >= 0 ? { i: h.storey, k, point: h.point } : null;
  };
  const onWallClick = (e: ThreeEvent<MouseEvent>) => {
    if (busy.current) return;
    // a storey is picked alone only in the picker on the left (the architect, 2026-12-15): a click on a wall picks nothing
    e.stopPropagation();
  };
  const onWall = (e: ThreeEvent<PointerEvent>) => {
    if (busy.current) return;
    e.stopPropagation();
    const w = wallAt(e);
    if (!w) { if (hover) setHover(null); return; }
    const { i, k } = w;
    const g = groups.current[i];
    if (!g) return;
    const p = g.worldToLocal(w.point.clone());
    if (hover && hover.i === i && hover.wall === k && Math.hypot(hover.at[0] - p.x, hover.at[1] - p.y, hover.at[2] - p.z) < 0.05) return;
    setHover({ i, apt: "", room: null, wall: k, at: [p.x, p.y, p.z] });
  };

  const tip = useMemo(() => {
    if (!hover) return null;
    if (hover.wall !== undefined) {
      const w = slabs?.[hover.i]?.walls[hover.wall];
      if (!w) return null;
      const tx = textsIn(SITE, lang);
      const label = tx.wallLabel(tx.wallKind(w.kind), Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]));
      if (material) return { eyebrow: tx.tipMaterial, label, value: w.util === 1 ? tx.takenOut : tx.kept, swatch: w.util === 1 ? utilColour3D(0.95) : T.context.apartment.outline.colour };
      return { eyebrow: tx.tipUtilisation, label, value: tx.percent(w.util), swatch: w.util > 1 ? UTIL_OVER : utilColour3D(w.util) };
    }
    const a = data.model.apartments.find((x) => x.id === hover.apt);
    if (!a) return null;
    const r = hover.room ? data.model.shown[a.id]?.drawing?.rooms.find((x) => x.key === hover.room) : null;
    const v = C.mode === "measure" && paint ? unitAt(paint, a.id, hover.room) : null;
    return tipOf(a, r ? { name: r.name, area: r.area_m2 } : null, v ? { title: paint!.title, value: v.words, colour: v.colour } : null);
  }, [hover?.apt, hover?.room, hover?.wall, hover?.i, data.model, slabs, C.mode, paint, material, T, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => invalidate(), [hover, invalidate]);

  // a click selects what lights up under the pointer (an apartment on any storey shown; in a selected one, a room);
  // nothing else: a storey is picked alone only in the picker on the left (the architect, 2026-12-15)
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (busy.current || e.delta > 4) return;
    e.stopPropagation();
    const h = hitOf(e);
    if (!h) return;
    const { hit } = h;
    if (!hit) return;
    const shift = e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey;
    data.onSelect(pick(data.selection, hit, shift));
  };

  // a handle for the screenshots of the 3D view (as SiteScene's __site3d): where the cores and the extension stand
  useEffect(() => {
    const w = window as unknown as { __ext3d?: unknown };
    w.__ext3d = {
      triangles: ext3d.triangles + detail.reduce((s2, d) => s2 + (d?.triangles ?? 0), 0),
      where: () => {
        const top = groups.current[n - 1], low = groups.current[0];
        if (!top || !low) return null;
        const at = (g: THREE.Group, x: number, y: number, z: number) => g.localToWorld(new THREE.Vector3(x, y, z)).toArray();
        const cores = data.cores.map((r) => {
          const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
          return { top: at(top, cx, built.h, cz), low: at(low, cx, 0, cz) };
        });
        const b = built.box;
        const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
        return { cores, centre: at(low, cx, (n * built.h) / 2, cz), base: at(low, cx, 0, cz), size: [b[2] - b[0], b[3] - b[1], n * built.h], axis: at(low, cx + 1, 0, cz) };
      },
      // where on the page the k-th apartment of storey fi (the top one by default; by its number of rooms) shows its
      // largest room's top, for a click as a visitor would make it
      room: (k = 0, nth = 0, fi = n - 1) => {
        const g = groups.current[fi];
        const layouts = data.model.layouts;
        if (!g) return null;
        const apts = data.model.apartments.filter((a) => a.floor === layouts[fi]?.floor && (data.model.shown[a.id]?.drawing?.rooms.length ?? 0) > 0);
        apts.sort((a, b2) => (data.model.shown[b2.id]?.drawing?.rooms.length ?? 0) - (data.model.shown[a.id]?.drawing?.rooms.length ?? 0));
        const a = apts[k];
        if (!a) return null;
        const areaOf = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0));
        const big = [...data.model.shown[a.id]!.drawing!.rooms].sort((x, y) => areaOf(y.rings[0] as [number, number][]) - areaOf(x.rings[0] as [number, number][]))[nth];
        if (!big) return null;
        const ring = big.rings[0];
        const x = ring.reduce((s, p) => s + p[0], 0) / ring.length, y = ring.reduce((s, p) => s + p[1], 0) / ring.length;
        const v = g.localToWorld(new THREE.Vector3(x, built.h, y)).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { apartment: a.id, x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
      // an apartment's rooms: each one's type and where its middle stands in the world, on its floor (for a close view)
      rooms: (id: string) => {
        const a = data.model.apartments.find((x) => x.id === id);
        const fi = a ? data.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
        const g = groups.current[fi];
        if (!g) return [];
        return (data.model.shown[id]?.drawing?.rooms ?? []).map((r) => {
          const ring = r.rings[0] ?? [];
          const x = ring.reduce((s2, p) => s2 + p[0], 0) / (ring.length || 1), y = ring.reduce((s2, p) => s2 + p[1], 0) / (ring.length || 1);
          return { key: r.key, type: r.type, storey: fi, at: g.localToWorld(new THREE.Vector3(x, 0, y)).toArray() };
        });
      },
      // where an apartment's middle stands in the world, at its storey's top (for a close view)
      centreOf: (id: string) => {
        const a = data.model.apartments.find((x) => x.id === id);
        const fi = a ? data.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
        const rooms = a ? data.model.shown[a.id]?.drawing?.rooms ?? [] : [];
        const g = groups.current[fi];
        const pts = rooms.flatMap((r) => r.rings[0] ?? []);
        if (!g || !pts.length) return null;
        const x = pts.reduce((s2, p) => s2 + p[0], 0) / pts.length, y = pts.reduce((s2, p) => s2 + p[1], 0) / pts.length;
        return g.localToWorld(new THREE.Vector3(x, built.h, y)).toArray();
      },
      // where on the page the middle of the k-th nearest side face (towards the camera) of storey fi's apartments shows
      // (a hover on a lower storey's side, as a visitor points at it)
      side: (fi: number, k = 0) => {
        const g = groups.current[fi];
        if (!g) return null;
        const cam = camera.position;
        const r = gl.domElement.getBoundingClientRect();
        const out: { apartment: string; d: number; x: number; y: number }[] = [];
        for (const u of ext3d.storeys[fi] ? data.floors[fi].input.units : []) {
          const ring = u.rings[0] ?? [];
          const sgn = ring.reduce((s2, p, i) => s2 + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0) > 0 ? 1 : -1;
          ring.forEach((p, i) => {
            const q = ring[(i + 1) % ring.length];
            const ex = q[0] - p[0], ez = q[1] - p[1], l = Math.hypot(ex, ez);
            if (l < 2) return;
            // a facade: just outside it no apartment of the storey
            const ox = (p[0] + q[0]) / 2 + (ez / l) * sgn * 0.3, oz = (p[1] + q[1]) / 2 - (ex / l) * sgn * 0.3;
            const inRing = (rr: readonly (readonly number[])[]) => { let c = false; for (let a = 0, b = rr.length - 1; a < rr.length; b = a++) if (rr[a][1] > oz !== rr[b][1] > oz && ox < ((rr[b][0] - rr[a][0]) * (oz - rr[a][1])) / (rr[b][1] - rr[a][1]) + rr[a][0]) c = !c; return c; };
            if (data.floors[fi].input.units.some((o) => o.rings.some(inRing))) return;
            const m = g.localToWorld(new THREE.Vector3((p[0] + q[0]) / 2 + (ez / l) * sgn * 0.01, built.h * 0.45, (p[1] + q[1]) / 2 - (ex / l) * sgn * 0.01));
            const nrm = g.localToWorld(new THREE.Vector3((p[0] + q[0]) / 2 + (ez / l) * sgn, built.h * 0.45, (p[1] + q[1]) / 2 - (ex / l) * sgn)).sub(m);
            if (nrm.dot(cam.clone().sub(m)) <= 0) return;
            const v = m.clone().project(camera);
            out.push({ apartment: u.apt, d: m.distanceTo(cam), x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height });
          });
        }
        out.sort((a, b2) => a.d - b2.d);
        return out[k] ?? null;
      },
      // what the 3D view is built from, as plain data (no functions): for tools/export-apartment.ts, which works the
      // plan's walls, doors and furniture out again with the studio's own code
      data: () => ({
        sid: data.sid, model: data.model, floors: data.floors, look: data.look, widths: data.widths, cores: data.cores,
        storeys: ext3d.storeys.map((s, i) => ({ h: built.h, top: s.top, dy: built.storeys[i]?.dy ?? 0 })),
      }),
      // an apartment's doors as the plan's walls give them (wallsOf), with its storey's panels, for a check of the door
      // marks on real data
      doors: (id: string) => {
        const a = data.model.apartments.find((x) => x.id === id);
        const fi = a ? data.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
        const fl = data.floors[fi];
        const w = fl ? wallsOf(fl.input, data) : null;
        if (!w) return null;
        const plan = fl.input.units.find((u) => u.apt === id)?.plan;
        return { storey: fi, doors: w.doors[id] ?? [], planDoors: plan ? plan.doors.length : null, bearing: w.shapes.bearing, light: w.shapes.light };
      },
      // the apartments without an interior (no design shown), with their storey
      unfurnished: () => data.model.apartments.filter((a) => !data.model.shown[a.id]?.drawing).map((a) => {
        const storey = data.model.layouts.findIndex((l) => l.floor === a.floor);
        const ring = data.floors[storey]?.input.units.find((u) => u.apt === a.id)?.rings[0] ?? [];
        const g = groups.current[storey];
        const at = g && ring.length ? g.localToWorld(new THREE.Vector3(ring.reduce((s2, p) => s2 + p[0], 0) / ring.length, built.h, ring.reduce((s2, p) => s2 + p[1], 0) / ring.length)).toArray() : null;
        return { id: a.id, storey, at };
      }),
    };
    return () => { delete w.__ext3d; };
  }, [ext3d, detail, data, built, n, camera, gl]);

  // the selected apartment's detail, or a preview's: walls, floors and furniture (detail.ts), hit as solid
  const drawDetail = (d: ReturnType<typeof detailGeo>, i: number, key: string) => d && (
    <group key={key}>
      {d.faces && <mesh geometry={d.faces} material={mats.detail} userData={{ see: "solid", storey: i }} onClick={onClick} onPointerMove={onMove} onPointerOut={onOut} />}
      {d.hatched && <mesh geometry={d.hatched} material={mats.hatched} raycast={noRaycast} />}
      {d.wash && <mesh geometry={d.wash} material={mats.wash} raycast={noRaycast} renderOrder={1} />}
      {d.fat.map((f, k) => (
        <Line key={`f${k}`} points={f.pts} segments color={f.colour} lineWidth={f.px} transparent={f.opacity < 1} opacity={f.opacity} raycast={noRaycast} renderOrder={3} toneMapped={false} />
      ))}
      {d.glass && <mesh geometry={d.glass} material={mats.glass} raycast={noRaycast} renderOrder={2} />}
    </group>
  );
  // a click outside the building (the ground, the city, empty space; not an orbit's drag) lets the selection go, exactly as
  // Esc does (the architect, 2026-12-15: both work the same). R3F calls onPointerMissed on the root when a click hits none of the extension's faces.
  const downAt = useRef<[number, number] | null>(null);
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => { downAt.current = [e.clientX, e.clientY]; };
    el.addEventListener("pointerdown", down);
    return () => el.removeEventListener("pointerdown", down);
  }, [gl]);
  // (R3F may call it more than once for one click: the first call counts)
  const missedBy = useRef<Event | null>(null);
  const onMissed = (e: MouseEvent) => {
    if (missedBy.current === e) return;
    missedBy.current = e;
    if (busy.current || e.type !== "click" || !isClick(downAt.current, [e.clientX, e.clientY])) return;
    if (data.selection.length) data.onSelect([]);
  };
  const dash = T.apartmentLine;
  const white = dashColour(T);
  // the ghosts take no hit while the walls are shown (the pointer goes through them to the slabs); while apartments
  // are selected the pointer sees through them (hitOf) to the selected apartment, and on a ghost alone picks it
  const ghostsQuiet = walls;
  const ghostSee: See = data.selection.length > 0 ? "through" : "solid";
  return (
    <group position={[frame.anchor.x, frame.baseY, frame.anchor.z]} rotation-y={frameAngle(frame.bearingDeg)} onPointerMissed={onMissed}>
      {ext3d.storeys.map((s, i) => {
        if (!shown.has(i)) return null;
        const g = geos[i];
        return (
          <group key={i} ref={(x) => { groups.current[i] = x; }}>
            <mesh geometry={g.solid} material={mats.solid} userData={{ see: "solid", storey: i }} onClick={onClick} onPointerMove={onMove} onPointerOut={onOut} />
            {g.faded && (ghostsQuiet
              ? <mesh geometry={g.faded} material={mats.faded} raycast={noRaycast} renderOrder={2} />
              : <mesh geometry={g.faded} material={mats.faded} userData={{ see: ghostSee, storey: i }} onClick={onClick} onPointerMove={onMove} onPointerOut={onOut} renderOrder={2} />)}
            {g.dim && <mesh geometry={g.dim} material={mats.dim} userData={{ see: ghostSee, storey: i }} onClick={onClick} onPointerMove={onMove} onPointerOut={onOut} renderOrder={2} />}
            {slabs?.[i]?.geo && <mesh geometry={slabs[i]!.geo!} material={mats.solid} userData={{ slab: "solid", storey: i }} onPointerMove={onWall} onClick={onWallClick} onPointerOut={onOut} />}
            {slabs?.[i]?.facade && <mesh geometry={slabs[i]!.facade!} material={mats.facade} userData={{ slab: "facade", storey: i }} onPointerMove={onWall} onClick={onWallClick} onPointerOut={onOut} renderOrder={3} />}
            {g.shaft && <mesh geometry={g.shaft} material={mats.shaft} raycast={noRaycast} renderOrder={2} />}
            {g.missing && <mesh geometry={g.missing} material={mats.missing} userData={{ see: "solid", storey: i }} onClick={onClick} onPointerMove={onMove} onPointerOut={onOut} renderOrder={3} />}
            {drawDetail(detail[i], i, "d")}
            {pv && pv.fi === i && drawDetail(pv.geo, i, "p")}
            {g.hatch && <mesh geometry={g.hatch} material={mats.hatch} raycast={noRaycast} renderOrder={1} />}
            {g.hatchGhost && <mesh geometry={g.hatchGhost} material={mats.hatchGhost} raycast={noRaycast} renderOrder={3} />}
            {g.coreFaces && <mesh geometry={g.coreFaces} material={mats.core} raycast={noRaycast} renderOrder={2} />}
            {s.context.map((l, k) => (
              <Line key={`c${k}`} points={l.pts} segments color={l.colour} lineWidth={l.px} transparent opacity={l.opacity} depthWrite={false} raycast={noRaycast} renderOrder={3} toneMapped={false} />
            ))}
            {i === lowest && mass && (
              <group ref={massRef}>
                <mesh geometry={mass.geo} material={mats.below} raycast={noRaycast} />
                <Line points={mass.pts} segments color={mass.edge.colour} lineWidth={mass.edge.px} transparent opacity={mass.edge.opacity} depthWrite={false} raycast={noRaycast} renderOrder={3} toneMapped={false} />
              </group>
            )}
            <lineSegments geometry={g.lines} material={mats.line} raycast={noRaycast} />
            {g.fadedLines && <lineSegments geometry={g.fadedLines} material={mats.fadedLine} raycast={noRaycast} renderOrder={2} />}
            {!walls && ([[s.dashed, dash.halo.opacity], [s.dashedGhost, T.ghost.edgeOpacity * dash.halo.opacity], ...(i === lowest ? [[s.foot, dash.halo.opacity], [s.footGhost, T.ghost.edgeOpacity * dash.halo.opacity]] : [])] as [[number, number, number][], number][]).map(([pts, op], k) => pts.length > 1 && (
              <group key={k}>
                {/* the halo: a soft dark band under the dashes only (the same dash pattern), its gaps empty. Both lines go in the
                    transparent pass (renderOrder orders only within a pass): an opaque dash was drawn first and the halo
                    over it, which greyed it to 192 */}
                <Line points={pts} segments color={dash.halo.colour} lineWidth={dash.halo.widthPx} transparent opacity={op} depthWrite={false} dashed dashSize={dash.dashM} gapSize={dash.gapM} raycast={noRaycast} renderOrder={4} toneMapped={false} />
                <Line points={pts} segments color={white} lineWidth={dash.widthPx} transparent dashed dashSize={dash.dashM} gapSize={dash.gapM} raycast={noRaycast} renderOrder={5} toneMapped={false} />
              </group>
            ))}
            {hover?.i === i && tip && (
              <Html position={hover.at} zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
                <Tip3D x={0} y={0} {...tip} />
              </Html>
            )}
            {(marks.get(i)?.length ?? 0) > 1 && <Line points={marks.get(i)!} segments color={SITE_3D[dark ? "dark" : "light"].pick.line} lineWidth={3} raycast={noRaycast} renderOrder={6} toneMapped={false} />}
          </group>
        );
      })}
      {failItems.length > 0 && (
        <FailTags3D items={failItems} groups={groups} shown={shown} hot={hoverApt} onPick={(apartment, design, shift) => data.onSelect(pick(data.selection, { apartment, room: null, design }, shift))} />
      )}
    </group>
  );
}

/** A detail model's geometry for three (its layers as buffers, its fat lines as they are), or null. */
function detailGeo(d: DetailStorey | null) {
  if (!d) return null;
  const mk = (l: { positions: Float32Array; colors: Float32Array }) => {
    if (!l.positions.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(l.positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(l.colors, 3));
    g.computeBoundingSphere();
    return g;
  };
  return { faces: mk(d.faces), glass: mk(d.glass), hatched: mk(d.hatched), wash: mk(d.wash), fat: d.fat, triangles: (d.faces.positions.length + d.glass.positions.length + d.hatched.positions.length + d.wash.positions.length) / 9 };
}
function disposeDetail(d: ReturnType<typeof detailGeo>) {
  d?.faces?.dispose(); d?.glass?.dispose(); d?.hatched?.dispose(); d?.wash?.dispose();
}
