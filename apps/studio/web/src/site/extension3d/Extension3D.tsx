// The storeys on the roof in one of the proposed styles (proposal "3D view of the extension: styles"; style.ts), in place
// of today's (src/site/Storeys3D.tsx) when the address asks for one. It keeps Storeys3D's behaviour as it is: the 2D to
// 3D move (`spread`), the floor selector (the storeys above the selected one lifted away as ghosts, those below grey),
// a click selects a storey, then an apartment or a room; the selection outlined in clay. What changes is the drawing
// (build.ts) and its colours (colours.ts): by default the apartments' type colours, an apartment selected its rooms,
// a measure shown its ramp. Flat colours under the city's flat light, thin lines like the city's edges; no shadows.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { BuiltStoreys } from "../storeys";
import { frameAngle } from "../storeys";
import type { StoreysData } from "../storeysData";
import type { StoreysFrame } from "../Storeys3D";
import { hitAt } from "../../studio/anchor";
import { pick } from "../../studio/context";
import { useThemeName } from "../GroundMap";
import { palette } from "../look3d";
import { paintNow } from "../../ui/MeasurePaint";
import { subscribeOverlayLine } from "../../ui/usePerfOverlay";
import { buildExtension, EXT_M } from "./build";
import { colours } from "./colours";
import type { ExtPick } from "./style";

const LIFT_M = 4.5;
const LIFT_S = 0.45;
const noRaycast = () => undefined;

export function Extension3D({ built, frame, spread, sel, data, busy, onStorey, pick: ext }: {
  built: BuiltStoreys;
  frame: StoreysFrame;
  spread: { current: number };
  sel: number | null;
  data: StoreysData;
  busy: { current: boolean };
  onStorey: (i: number) => void;
  pick: ExtPick;
}): ReactElement {
  const invalidate = useThree((s) => s.invalidate);
  const dark = useThemeName() !== "light";
  // the measure shown: the panel's paint (re-read on every change of the overlay line)
  const paint = useSyncExternalStore(subscribeOverlayLine, paintNow, paintNow);
  const typeOf = useMemo(() => {
    const m = new Map<string, string>();
    data.model.layouts.forEach((l) => l.units.forEach((u) => {
      const a = data.model.apartments.find((x) => x.floor === l.floor && x.unitId === u.id);
      if (a) m.set(a.id, u.color);
    }));
    return (apt: string) => m.get(apt) ?? null;
  }, [data.model]);
  const C = useMemo(() => colours({ dark, typeOf, selection: data.selection, paint, sel: ext.sel }), [dark, typeOf, data.selection, paint, ext.sel]);
  const side = palette("A", dark).side;
  const style = ext.style === "today" ? "cardboard" : ext.style;
  const ext3d = useMemo(() => buildExtension(data, style, C, built.h, side), [data, style, C, built.h, side]);
  const geos = useMemo(() => ext3d.storeys.map((s) => {
    const solid = new THREE.BufferGeometry();
    solid.setAttribute("position", new THREE.BufferAttribute(s.solid.positions, 3));
    solid.setAttribute("color", new THREE.BufferAttribute(s.solid.colors, 3));
    solid.computeBoundingSphere();
    const lines = new THREE.BufferGeometry();
    lines.setAttribute("position", new THREE.BufferAttribute(s.lines, 3));
    const edges = new THREE.BufferGeometry();
    edges.setAttribute("position", new THREE.BufferAttribute(s.edges, 3));
    let skin: THREE.BufferGeometry | null = null;
    if (s.skin) {
      skin = new THREE.BufferGeometry();
      skin.setAttribute("position", new THREE.BufferAttribute(s.skin, 3));
    }
    return { solid, lines, edges, skin };
  }), [ext3d]);
  useEffect(() => () => geos.forEach((g) => { g.solid.dispose(); g.lines.dispose(); g.edges.dispose(); g.skin?.dispose(); }), [geos]);
  const N = C.N;
  const mats = useMemo(() => ({
    solid: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    grey: new THREE.MeshBasicMaterial({ color: N.other, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    ghost: new THREE.MeshBasicMaterial({ color: N.skin, toneMapped: false, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    skin: new THREE.MeshBasicMaterial({ color: N.skin, toneMapped: false, transparent: true, opacity: N.dark ? 0.07 : 0.28, depthWrite: false, side: THREE.DoubleSide }),
    line: new THREE.LineBasicMaterial({ color: N.line, transparent: true, opacity: N.lineA, toneMapped: false }),
    edge: new THREE.LineBasicMaterial({ color: N.edge, transparent: true, opacity: N.edgeA, toneMapped: false }),
    faint: new THREE.LineBasicMaterial({ color: N.edge, transparent: true, opacity: 0.16, toneMapped: false }),
  }), [N]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  const groups = useRef<(THREE.Group | null)[]>([]);
  const n = ext3d.storeys.length;
  const lift = useRef<number[]>([]);
  const H = built.h + (ext.explode ? EXT_M.explode : 0);
  const target = (i: number) => (sel !== null && i > sel ? LIFT_M : 0);
  const place = () => {
    const k = spread.current;
    let moving = false;
    for (let i = 0; i < n; i++) {
      const g = groups.current[i];
      if (!g) continue;
      const dy = built.storeys[i]?.dy ?? 0;
      const l = lift.current[i] ?? 0;
      g.position.set(0, k * i * H + l, (1 - k) * dy);
      if (Math.abs(l - target(i)) > 1e-3) moving = true;
    }
    return moving;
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
    if (moving) invalidate();
  });
  useEffect(() => {
    place();
    invalidate();
  }, [geos, sel, H, frame.anchor.x, frame.anchor.z, frame.bearingDeg, frame.baseY]); // eslint-disable-line react-hooks/exhaustive-deps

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
      const y = (ext3d.storeys[fi]?.top ?? built.h) + 0.06;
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

  // a handle for the proposal's screenshots: where the cores and the extension stand in the scene
  useEffect(() => {
    const w = window as unknown as { __ext3d?: unknown };
    w.__ext3d = {
      style: style,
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
        return { cores, centre: at(low, cx, (n * H) / 2, cz), base: at(low, cx, 0, cz), size: [b[2] - b[0], b[3] - b[1], n * H], axis: at(low, cx + 1, 0, cz) };
      },
      // select the apartment of the top storey with the most rooms, as a click on it would (its largest room's middle)
      select: (k = 0) => {
        const layouts = data.model.layouts;
        const fi = layouts.length - 1;
        const apts = data.model.apartments.filter((a) => a.floor === layouts[fi]?.floor && (data.model.shown[a.id]?.drawing?.rooms.length ?? 0) > 0);
        apts.sort((a, b2) => (data.model.shown[b2.id]?.drawing?.rooms.length ?? 0) - (data.model.shown[a.id]?.drawing?.rooms.length ?? 0));
        const a = apts[k];
        if (!a) return null;
        const r = data.model.shown[a.id]!.drawing!.rooms.map((q) => ({ q, ar: Math.abs(q.rings[0].reduce((s, p, i, rr) => s + p[0] * rr[(i + 1) % rr.length][1] - rr[(i + 1) % rr.length][0] * p[1], 0)) })).sort((x, y) => y.ar - x.ar)[0].q;
        const ring = r.rings[0];
        const x = ring.reduce((s, p) => s + p[0], 0) / ring.length, y = ring.reduce((s, p) => s + p[1], 0) / ring.length;
        const hit = hitAt({ x, y: y + (built.storeys[fi]?.dy ?? 0) }, data.model);
        data.onSelect(pick([], hit, false));
        return a.id;
      },
      clear: () => data.onSelect([]),
    };
    return () => { delete w.__ext3d; };
  }, [style, data, built, n, H]);

  return (
    <group position={[frame.anchor.x, frame.baseY, frame.anchor.z]} rotation-y={frameAngle(frame.bearingDeg)}>
      {ext3d.storeys.map((s, i) => {
        const ghost = sel !== null && i > sel;
        const grey = sel !== null && i < sel;
        const g = geos[i];
        return (
          <group key={i} ref={(x) => { groups.current[i] = x; }}>
            <mesh geometry={g.solid} material={ghost ? mats.ghost : grey ? mats.grey : mats.solid} onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={ghost ? 2 : 0} />
            {!ghost && <lineSegments geometry={g.lines} material={grey ? mats.faint : mats.line} raycast={noRaycast} />}
            <lineSegments geometry={g.edges} material={ghost || grey ? mats.faint : mats.edge} raycast={noRaycast} />
            {g.skin && !ghost && <mesh geometry={g.skin} material={mats.skin} raycast={noRaycast} renderOrder={3} />}
            {!ghost && !grey && s.dashed.length > 1 && (
              <Line points={s.dashed} segments color={N.dash} lineWidth={2.2} dashed dashSize={0.7} gapSize={0.35} transparent opacity={0.95} raycast={noRaycast} />
            )}
            {!ghost && (marks.get(i) ?? []).map((pts, k) => <Line key={k} points={pts} color={N.clay} lineWidth={3} raycast={noRaycast} />)}
          </group>
        );
      })}
    </group>
  );
}
