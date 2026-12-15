// The storeys on the roof in style A "Cardboard" (ui's EXTENSION_3D; build.ts, colours.ts), the extension's 3D view, after
// the old demonstrator's semi-transparent style. It keeps Storeys3D's behaviour: the 2D to 3D move (`spread`), the floor
// selector, a click selects a storey, then an apartment or a room. A storey picked: only that storey is drawn. Apartments
// selected: only their storeys are drawn, the selected apartments solid in their room colours, the others there ghosts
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
import { EXTENSION_3D, SITE_3D, Tip3D } from "@spatialtimber/ui";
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
import { buildExtension, EXT_M, storeysShown } from "./build";
import { tipOf } from "./hover";
import { colours, dashColour } from "./colours";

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
  // the hover (set by the pointer below): what lights up, baked into the faces' colours
  const [hover, setHover] = useState<{ i: number; apt: string; room: string | null; at: [number, number, number] } | null>(null);
  const hoverApt = hover?.apt ?? null, hoverRoom = hover?.room ?? null;
  const ext3d = useMemo(() => buildExtension(data, C, built.h, side, hoverApt ? { apt: hoverApt, room: hoverRoom } : null), [data, C, built.h, side, hoverApt, hoverRoom]);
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
    faded: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.ghost.faceOpacity, depthWrite: false }),
    shaft: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: T.core.shaftOpacity, depthWrite: false }),
    missing: hatchMaterial(T.missing.hatch, T.missing.hatchOpacity, T.missing.fillOpacity, H.pitchM, H.widthM),
    line: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    fadedLine: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: T.ghost.edgeOpacity, depthWrite: false }),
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
  const place = () => {
    const k = spread.current;
    for (let i = 0; i < n; i++) {
      const g = groups.current[i];
      if (!g) continue;
      const dy = built.storeys[i]?.dy ?? 0;
      g.position.set(0, k * i * built.h, (1 - k) * dy);
    }
  };
  const last = useRef(spread.current);
  useFrame(() => {
    if (last.current !== spread.current) {
      last.current = spread.current;
      place();
      invalidate();
    }
  });

  // the storeys drawn: the one picked alone, else the selected apartments' storeys, else all (build.ts storeysShown)
  const shown = useMemo(() => {
    const layouts = data.model.layouts;
    const fis = data.selection.map((it) => {
      const a = data.model.apartments.find((x) => x.id === it.apartment);
      return a ? layouts.findIndex((l) => l.floor === a.floor) : -1;
    });
    return storeysShown(n, sel, fis);
  }, [n, sel, data.selection, data.model]);
  const lowest = Math.min(...shown);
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
  const onMove = (i: number) => (e: ThreeEvent<PointerEvent>) => {
    if (busy.current) return;
    e.stopPropagation();
    const g = groups.current[i];
    if (!g) return;
    const p = g.worldToLocal(e.point.clone());
    const hit = hitAt({ x: p.x, y: p.z + (built.storeys[i]?.dy ?? 0) }, data.model);
    if (!hit) { if (hover) setHover(null); return; }
    const room = hit.room && data.selection.some((x) => x.apartment === hit.apartment) ? hit.room.key : null;
    const same = hover && hover.i === i && hover.apt === hit.apartment && hover.room === room;
    if (same && Math.hypot(hover.at[0] - p.x, hover.at[1] - p.y, hover.at[2] - p.z) < 0.05) return;
    setHover({ i, apt: hit.apartment, room, at: [p.x, p.y, p.z] });
  };
  const onOut = () => setHover(null);
  useEffect(() => setHover(null), [data, C, shown]);
  const tip = useMemo(() => {
    if (!hover) return null;
    const a = data.model.apartments.find((x) => x.id === hover.apt);
    if (!a) return null;
    const r = hover.room ? data.model.shown[a.id]?.drawing?.rooms.find((x) => x.key === hover.room) : null;
    return tipOf(a, r ? { name: r.name, area: r.area_m2 } : null);
  }, [hover?.apt, hover?.room, data.model]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => invalidate(), [hover, invalidate]);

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
      room: (k = 0, nth = 0) => {
        const fi = n - 1, g = groups.current[fi];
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
    };
    return () => { delete w.__ext3d; };
  }, [ext3d, data, built, n, camera, gl]);

  const dash = T.apartmentLine;
  const white = dashColour(T);
  return (
    <group position={[frame.anchor.x, frame.baseY, frame.anchor.z]} rotation-y={frameAngle(frame.bearingDeg)}>
      {ext3d.storeys.map((s, i) => {
        if (!shown.has(i)) return null;
        const g = geos[i];
        return (
          <group key={i} ref={(x) => { groups.current[i] = x; }}>
            <mesh geometry={g.solid} material={mats.solid} onClick={onClick(i)} onPointerMove={onMove(i)} onPointerOut={onOut} />
            {g.faded && <mesh geometry={g.faded} material={mats.faded} onClick={onClick(i)} onPointerMove={onMove(i)} onPointerOut={onOut} renderOrder={2} />}
            {g.shaft && <mesh geometry={g.shaft} material={mats.shaft} onClick={onClick(i)} onPointerMove={onMove(i)} onPointerOut={onOut} renderOrder={2} />}
            {g.missing && <mesh geometry={g.missing} material={mats.missing} onClick={onClick(i)} onPointerMove={onMove(i)} onPointerOut={onOut} renderOrder={3} />}
            <lineSegments geometry={g.lines} material={mats.line} raycast={noRaycast} />
            {g.fadedLines && <lineSegments geometry={g.fadedLines} material={mats.fadedLine} raycast={noRaycast} renderOrder={2} />}
            {s.dashed.length > 1 && (
              <Line points={s.dashed} segments color={white} lineWidth={dash.widthPx} dashed dashSize={dash.dashM} gapSize={dash.gapM} raycast={noRaycast} renderOrder={5} />
            )}
            {i === lowest && s.foot.length > 1 && (
              <Line points={s.foot} segments color={white} lineWidth={dash.widthPx} dashed dashSize={dash.dashM} gapSize={dash.gapM} raycast={noRaycast} renderOrder={5} />
            )}
            {hover?.i === i && tip && (
              <Html position={hover.at} zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
                <Tip3D x={0} y={0} {...tip} />
              </Html>
            )}
            {(marks.get(i)?.length ?? 0) > 1 && <Line points={marks.get(i)!} segments color={SITE_3D[dark ? "dark" : "light"].pick.line} lineWidth={3} raycast={noRaycast} renderOrder={6} />}
          </group>
        );
      })}
    </group>
  );
}
