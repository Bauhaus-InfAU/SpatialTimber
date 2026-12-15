// The storeys on the roof in style A "Cardboard" (ui's EXTENSION_3D; build.ts, colours.ts), the extension's 3D view. It
// keeps Storeys3D's behaviour as it is: the 2D to 3D move (`spread`), the floor selector (the storeys above the selected
// one lifted away as ghosts, those below grey), a click selects a storey, then an apartment or a room; the selection
// outlined in clay. The drawing: by default the apartments in their type colours; one selected shows its rooms and the
// rest fades to near transparent; a measure shown overrides both; a missing apartment or value is no face but a hatch
// that drifts slowly (standing still under prefers-reduced-motion). Flat colours under the city's flat light, no shadows.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { EXTENSION_3D, SITE_3D, fade3D, utilColour3D } from "@spatialtimber/ui";
import type { BuiltStoreys } from "../storeys";
import { frameAngle } from "../storeys";
import type { StoreysData } from "../storeysData";
import type { StoreysFrame } from "../Storeys3D";
import { hitAt } from "../../studio/anchor";
import { pick } from "../../studio/context";
import { useThemeName } from "../GroundMap";
import { palette } from "../look3d";
import type { Paint } from "../../studio/perfBrush";
import { overlayLineNow, shownLine, subscribeOverlayLine } from "../../ui/usePerfOverlay";
import { buildExtension, EXT_M } from "./build";
import { colours } from "./colours";

const LIFT_M = 4.5;
const LIFT_S = 0.45;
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

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The missing hatch: no fill, 45 degree lines on every face of the box (`missingHatch`, metres), drifting `uDrift`
 *  metres across the lines. The stripes run on the storey's own frame, so every face of a box is hatched alike. */
function hatchMaterial(col: string, a: number, fill: number, pitch: number, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(col) }, uA: { value: a }, uFill: { value: fill }, uPitch: { value: pitch }, uWidth: { value: width }, uDrift: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vP;
      void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uC; uniform float uA; uniform float uFill; uniform float uPitch; uniform float uWidth; uniform float uDrift;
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

export function Extension3D({ built, frame, spread, sel, data, busy, onStorey }: {
  built: BuiltStoreys;
  frame: StoreysFrame;
  spread: { current: number };
  sel: number | null;
  data: StoreysData;
  busy: { current: boolean };
  onStorey: (i: number) => void;
}): ReactElement {
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const dark = useThemeName() !== "light";
  // the measure shown: the panel's paint (re-read on every change of the overlay line)
  const paint = useSyncExternalStore(subscribeOverlayLine, paint3d, paint3d);
  const typeOf = useMemo(() => {
    const m = new Map<string, string>();
    data.model.layouts.forEach((l) => l.units.forEach((u) => {
      const a = data.model.apartments.find((x) => x.floor === l.floor && x.unitId === u.id);
      if (a) m.set(a.id, u.color);
    }));
    return (apt: string) => m.get(apt) ?? null;
  }, [data.model]);
  const C = useMemo(() => colours({ dark, typeOf, selection: data.selection, paint }), [dark, typeOf, data.selection, paint]);
  const side = palette("A", dark).side;
  const ext3d = useMemo(() => buildExtension(data, C, built.h, side), [data, C, built.h, side]);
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
      shaft: s.shaft.positions.length ? mk(s.shaft.positions, s.shaft.colors) : null,
      missing: s.missing.length ? mk(s.missing) : null,
      lines: mk(s.lines.positions, s.lines.colors),
      fadedLines: s.fadedLines.positions.length ? mk(s.fadedLines.positions, s.fadedLines.colors) : null,
    };
  }), [ext3d]);
  useEffect(() => () => geos.forEach((g) => Object.values(g).forEach((x) => x?.dispose())), [geos]);
  const T = C.T;
  const H = EXTENSION_3D.missingHatch;
  const mats = useMemo(() => ({
    solid: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    faded: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.fade.faceOpacity, depthWrite: false }),
    shaft: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.core.shaftOpacity, depthWrite: false }),
    missing: hatchMaterial(T.missing.hatch, T.missing.hatchOpacity, T.missing.fillOpacity, H.pitchM, H.widthM),
    // the floor selector: the storeys above the picked one lifted away as ghosts, those below in EXTENSION_3D's below
    ghost: new THREE.MeshBasicMaterial({ color: T.fade.toward, toneMapped: false, transparent: true, opacity: T.fade.faceOpacity, depthWrite: false, side: THREE.DoubleSide }),
    grey: new THREE.MeshBasicMaterial({ color: T.below.face, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    line: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    fadedLine: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: T.fade.lineOpacity, depthWrite: false }),
    faint: new THREE.LineBasicMaterial({ color: T.below.line, toneMapped: false }),
  }), [T, H]);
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
  const lift = useRef<number[]>([]);
  const target = (i: number) => (sel !== null && i > sel ? LIFT_M : 0);
  const place = () => {
    const k = spread.current;
    for (let i = 0; i < n; i++) {
      const g = groups.current[i];
      if (!g) continue;
      const dy = built.storeys[i]?.dy ?? 0;
      g.position.set(0, k * i * built.h + (lift.current[i] ?? 0), (1 - k) * dy);
    }
  };
  const last = useRef(spread.current);
  useFrame((_, dt) => {
    let moving = false;
    for (let i = 0; i < n; i++) {
      const t = target(i);
      const l = lift.current[i] ?? 0;
      if (Math.abs(l - t) > 1e-3) {
        const step = (LIFT_M / LIFT_S) * Math.min(dt, 0.05);
        lift.current[i] = l < t ? Math.min(t, l + step) : Math.max(t, l - step);
        moving = true;
      } else lift.current[i] = t;
    }
    if (moving || last.current !== spread.current) {
      last.current = spread.current;
      place();
      invalidate();
    }
  });
  useEffect(() => {
    place();
    invalidate();
  }, [geos, sel, frame.anchor.x, frame.anchor.z, frame.bearingDeg, frame.baseY]); // eslint-disable-line react-hooks/exhaustive-deps

  // the apartments and rooms selected, outlined in clay over the storey's top
  const marks = useMemo(() => {
    const out = new Map<number, [number, number, number][][]>();
    const layouts = data.model.layouts;
    for (const it of data.selection) {
      const a = data.model.apartments.find((x) => x.id === it.apartment);
      if (!a) continue;
      const fi = layouts.findIndex((l) => l.floor === a.floor);
      const unit = layouts[fi]?.units.find((u) => u.id === a.unitId);
      if (!unit) continue;
      const room = it.room ? data.model.shown[a.id]?.drawing?.rooms.find((r) => r.key === it.room?.key) : null;
      const rings = room ? room.rings.map((r) => r.map(([x, y]) => ({ x, y }))) : unit.rings;
      const y = (ext3d.storeys[fi]?.top ?? built.h) + EXT_M.dashOver + 0.03;
      const list = out.get(fi) ?? [];
      for (const r of rings) if (r.length > 2) list.push([...r, r[0]].map((p) => [p.x, y, p.y] as [number, number, number]));
      out.set(fi, list);
    }
    return out;
  }, [data.selection, data.model, ext3d, built.h]);
  useEffect(() => invalidate(), [marks, mats, invalidate]);

  const onClick = (i: number) => (e: ThreeEvent<MouseEvent>) => {
    if (busy.current || e.delta > 4) return;
    e.stopPropagation();
    if (i !== sel) { onStorey(i); return; }
    const g = groups.current[i];
    if (!g) return;
    const p = g.worldToLocal(e.point.clone());
    const dy = built.storeys[i]?.dy ?? 0;
    const hit = hitAt({ x: p.x, y: p.z + dy }, data.model);
    const shift = e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey;
    data.onSelect(pick(data.selection, hit, shift));
  };

  // a handle for the screenshots of the 3D view (as SiteScene's __site3d): where the cores and the extension stand
  useEffect(() => {
    const w = window as unknown as { __ext3d?: unknown };
    w.__ext3d = {
      triangles: ext3d.triangles,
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
      // where on the page the k-th apartment of the top storey (by its number of rooms) shows its largest room's top,
      // for a click as a visitor would make it
      room: (k = 0) => {
        const fi = n - 1, g = groups.current[fi];
        const layouts = data.model.layouts;
        if (!g) return null;
        const apts = data.model.apartments.filter((a) => a.floor === layouts[fi]?.floor && (data.model.shown[a.id]?.drawing?.rooms.length ?? 0) > 0);
        apts.sort((a, b2) => (data.model.shown[b2.id]?.drawing?.rooms.length ?? 0) - (data.model.shown[a.id]?.drawing?.rooms.length ?? 0));
        const a = apts[k];
        if (!a) return null;
        const areaOf = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0));
        const big = [...data.model.shown[a.id]!.drawing!.rooms].sort((x, y) => areaOf(y.rings[0] as [number, number][]) - areaOf(x.rings[0] as [number, number][]))[0];
        const ring = big.rings[0];
        const x = ring.reduce((s, p) => s + p[0], 0) / ring.length, y = ring.reduce((s, p) => s + p[1], 0) / ring.length;
        const v = g.localToWorld(new THREE.Vector3(x, built.h, y)).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { apartment: a.id, x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
    };
    return () => { delete w.__ext3d; };
  }, [ext3d, data, built, n, camera, gl]);

  // Walls: the carrying walls of the structure run along the boxes' tops, each in its utilisation's colour (ui's
  // utilColour3D: the measure ramp from sand, so a low value does not read as white on the light base); faded with the
  // rest while an apartment is selected; the walls that do not carry stay the rooms' thin lines
  const loads = useMemo(() => built.loads.map((ws) => {
    if (!ws.length) return null;
    const y = built.h + EXT_M.loadOver;
    const pts: [number, number, number][] = [], cols: [number, number, number][] = [];
    for (const w of ws) {
      const c = new THREE.Color(utilColour3D(w.util));
      pts.push([w.a[0], y, w.a[1]], [w.b[0], y, w.b[1]]);
      cols.push([c.r, c.g, c.b], [c.r, c.g, c.b]);
    }
    return { pts, cols };
  }), [built]);
  const dash = T.apartmentLine;
  const dashFaded = fade3D(dash.colour, T.fade);
  return (
    <group position={[frame.anchor.x, frame.baseY, frame.anchor.z]} rotation-y={frameAngle(frame.bearingDeg)}>
      {ext3d.storeys.map((s, i) => {
        const ghost = sel !== null && i > sel;
        const grey = sel !== null && i < sel;
        const g = geos[i];
        const plain = !ghost && !grey;
        return (
          <group key={i} ref={(x) => { groups.current[i] = x; }}>
            <mesh geometry={g.solid} material={ghost ? mats.ghost : grey ? mats.grey : mats.solid} onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={ghost ? 2 : 0} />
            {g.faded && <mesh geometry={g.faded} material={ghost ? mats.ghost : grey ? mats.grey : mats.faded} onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={2} />}
            {g.shaft && <mesh geometry={g.shaft} material={ghost ? mats.ghost : grey ? mats.grey : mats.shaft} onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={2} />}
            {g.missing && <mesh geometry={g.missing} material={ghost ? mats.ghost : grey ? mats.grey : mats.missing} onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={3} />}
            {!ghost && <lineSegments geometry={g.lines} material={grey ? mats.faint : mats.line} raycast={noRaycast} />}
            {plain && g.fadedLines && <lineSegments geometry={g.fadedLines} material={mats.fadedLine} raycast={noRaycast} renderOrder={2} />}
            {plain && s.dashed.length > 1 && dash.gapColour && (
              <Line points={s.dashed} segments color={dash.gapColour} lineWidth={dash.widthPx} raycast={noRaycast} renderOrder={4} />
            )}
            {plain && s.dashed.length > 1 && (
              <Line renderOrder={5} points={s.dashed} segments color={dash.colour} lineWidth={dash.widthPx} dashed dashSize={dash.dashM} gapSize={dash.gapM} raycast={noRaycast} />
            )}
            {plain && s.dashedFaded.length > 1 && (
              <Line points={s.dashedFaded} segments color={dashFaded} lineWidth={dash.widthPx} dashed dashSize={dash.dashM} gapSize={dash.gapM} transparent opacity={T.fade.lineOpacity} depthWrite={false} raycast={noRaycast} />
            )}
            {plain && loads[i] && (C.mode === "rooms"
              ? <Line points={loads[i]!.pts} vertexColors={loads[i]!.cols} segments lineWidth={EXT_M.loadPx} transparent opacity={T.fade.lineOpacity} depthWrite={false} raycast={noRaycast} />
              : <Line points={loads[i]!.pts} vertexColors={loads[i]!.cols} segments lineWidth={EXT_M.loadPx} raycast={noRaycast} />)}
            {!ghost && (marks.get(i) ?? []).map((pts, k) => <Line key={k} points={pts} color={SITE_3D[dark ? "dark" : "light"].pick.line} lineWidth={3} raycast={noRaycast} />)}
          </group>
        );
      })}
    </group>
  );
}
