// The designed storeys in the 3D scene (H298; DESIGN.md 5.2, IN16): one mesh per storey from `buildStoreys`
// (src/site/storeys.ts) on the existing roof, the floor selector's look (the selected storey in full, the storeys
// above lifted away as ghosts, those below solid and grey; none selected: the closed building with its roof), the
// apartments selected in 2D outlined in clay, and a click: on another storey it selects that storey, on the selected
// one (or any storey of the closed building) it selects the apartment or room under it, as a click on the plan would
// (studio/anchor.ts `hitAt`, studio/context.ts `pick`). The 2D to 3D move: `spread` (0 the storeys lie in their places of
// the 2D stack down the page at the roof's height, 1 at their heights on the building) is set by the scene's director
// during its turn. Moves are animated in useFrame only while something moves (the canvas renders on demand).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { ThreeEvent } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { BuildInput, BuiltStoreys, StoreyStep } from "./storeys";
import { DECK_M, LOOK3D, buildStoreys, frameAngle } from "./storeys";
import type { StoreysData } from "./storeysData";
import type { XZ } from "./plan";
import { hitAt } from "../studio/anchor";
import { pick } from "../studio/context";
import { drawable, onStructure, structureNow } from "../parts/structureLayer";
import { Extension3D } from "./extension3d/Extension3D";
import { extStyle } from "./extension3d/style";

export const LIFT_M = 4.5;          // how far the storeys above the selected one lift away
const LIFT_S = 0.45;
const CLAY = "#d97757";
const noRaycast = () => undefined;

/** The storeys built from what the design canvas published, for a step that shows them; built again only when what
 *  they are made of changes (not on a change of the selection), and only while the 3D view is asked for (`active`):
 *  hidden, the last ones are kept and nothing is worked out. */
export function useBuiltStoreys(data: StoreysData | null, step: StoreyStep | null, storeyH: number, active: boolean): BuiltStoreys | null {
  const structure = useSyncExternalStore(onStructure, structureNow, structureNow);
  // a run shown while it runs is not drawn in 3D (its frames come several times a second); its result is, once read
  const run = data && step === "structure" && !structure.live ? drawable(structure, data.sid) : null;
  const src = useRef<BuildInput | null>(null);
  const at = useRef(0);
  const timer = useRef(0);
  const [, force] = useState(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (active) {
    const next = data && step ? { data, step, run, storeyH } : null;
    const k0 = keyOf(src.current), k1 = keyOf(next);
    if (k0.length !== k1.length || k0.some((x, i) => x !== k1[i])) {
      // at most one build in BUILD_GAP_MS while what they are made of keeps changing (a fill placing its designs one
      // by one); a change of step or the first build at once
      const now = performance.now();
      const wait = BUILD_GAP_MS - (now - at.current);
      if (!src.current || !next || src.current.step !== next.step || wait <= 0) {
        src.current = next;
        at.current = now;
      } else if (!timer.current) {
        timer.current = window.setTimeout(() => { timer.current = 0; force((n) => n + 1); }, wait);
      }
    }
  }
  const s = src.current;
  return useMemo(() => (s ? buildStoreys(s) : null), [s]);
}
const BUILD_GAP_MS = 600;
const keyOf = (s: BuildInput | null): unknown[] => (s ? [s.data.floors, s.data.look, s.data.widths, s.data.cores, s.data.model.layouts, s.data.model.apartments, s.step, s.run, s.storeyH] : []);

export type StoreysFrame = { anchor: XZ; bearingDeg: number; baseY: number };

function Storeys3DToday({ built, frame, spread, sel, data, busy, onStorey }: {
  built: BuiltStoreys;
  frame: StoreysFrame;
  /** 0: the 2D stack; 1: the building (the director writes it during the turn) */
  spread: { current: number };
  /** the storey selected (index in the stack), null: all, the closed building */
  sel: number | null;
  data: StoreysData;
  busy: { current: boolean };
  onStorey: (i: number) => void;
}): ReactElement {
  const invalidate = useThree((s) => s.invalidate);
  const geos = useMemo(() => {
    const mk = (g: { positions: Float32Array; normals: Float32Array; colors: Float32Array }) => {
      const b = new THREE.BufferGeometry();
      b.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
      b.setAttribute("normal", new THREE.BufferAttribute(g.normals, 3));
      b.setAttribute("color", new THREE.BufferAttribute(g.colors, 3));
      b.computeBoundingSphere();
      return b;
    };
    return { storeys: built.storeys.map(mk), roof: built.roof ? mk(built.roof) : null };
  }, [built]);
  useEffect(() => () => { geos.storeys.forEach((g) => g.dispose()); geos.roof?.dispose(); }, [geos]);
  const mats = useMemo(() => ({
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }),
    grey: new THREE.MeshStandardMaterial({ color: LOOK3D.grey, roughness: 0.96, metalness: 0 }),
    ghost: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, metalness: 0, transparent: true, opacity: 0.14, depthWrite: false }),
    roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, transparent: true, opacity: 1 }),
  }), []);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  // the storeys' groups, moved in useFrame: the spread, and each storey's lift toward its target
  const groups = useRef<(THREE.Group | null)[]>([]);
  const roofRef = useRef<THREE.Group | null>(null);
  const n = built.storeys.length;
  const lift = useRef<number[]>([]);
  const target = (i: number) => (sel !== null && i > sel ? LIFT_M : 0);
  const place = () => {
    const k = spread.current;
    let moving = false;
    for (let i = 0; i <= n; i++) {
      const g = i < n ? groups.current[i] : roofRef.current;
      if (!g) continue;
      const dy = i < n ? built.storeys[i].dy : built.storeys[n - 1]?.dy ?? 0;
      const l = lift.current[i] ?? 0;
      g.position.set(0, k * i * built.h + l, (1 - k) * dy);
      if (Math.abs(l - target(i)) > 1e-3) moving = true;
    }
    // the roof comes with the building, not over the plan's top storey (it would hide it from above)
    mats.roof.opacity = Math.max(0, Math.min(1, (k - 0.6) / 0.4));
    mats.roof.depthWrite = mats.roof.opacity > 0.99;
    if (roofRef.current) roofRef.current.visible = mats.roof.opacity > 0.01;
    return moving;
  };
  const last = useRef(spread.current);
  useFrame((_, dt) => {
    let moving = false;
    for (let i = 0; i <= n; i++) {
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
  // a change of the selection, of the storeys or of the frame: place them and draw once (the lift then moves in
  // useFrame); nothing else asks for a frame, so the page's other renders cost the scene nothing
  useEffect(() => {
    place();
    invalidate();
  }, [geos, sel, frame.anchor.x, frame.anchor.z, frame.bearingDeg, frame.baseY]); // eslint-disable-line react-hooks/exhaustive-deps

  // the apartments and rooms selected (in 2D or here), outlined in clay on their storey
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
      // on the floor and over the walls' tops (seen from above even where a block or a wall hides the floor)
      const list = out.get(fi) ?? [];
      for (const y of [DECK_M + 0.04, built.h + 0.04])
        for (const r of rings) if (r.length > 2) list.push([...r, r[0]].map((p) => [p.x, y, p.y] as [number, number, number]));
      out.set(fi, list);
    }
    return out;
  }, [data.selection, data.model, built.h]);
  useEffect(() => invalidate(), [marks, invalidate]);

  const onClick = (i: number) => (e: ThreeEvent<MouseEvent>) => {
    if (busy.current || e.delta > 4) return;
    e.stopPropagation();
    if (i !== sel) { onStorey(i); return; }
    const g = groups.current[i];
    if (!g) return;
    const p = g.worldToLocal(e.point.clone());
    const dy = built.storeys[i].dy;
    const hit = hitAt({ x: p.x, y: p.z + dy }, data.model);
    const shift = e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey;
    data.onSelect(pick(data.selection, hit, shift));
  };

  return (
    <group position={[frame.anchor.x, frame.baseY, frame.anchor.z]} rotation-y={frameAngle(frame.bearingDeg)}>
      {built.storeys.map((_, i) => {
        const ghost = sel !== null && i > sel;
        const grey = sel !== null && i < sel;
        return (
          <group key={i} ref={(g) => { groups.current[i] = g; }}>
            <mesh geometry={geos.storeys[i]} material={ghost ? mats.ghost : grey ? mats.grey : mats.solid} castShadow={!ghost} receiveShadow onClick={onClick(i)} raycast={ghost ? noRaycast : THREE.Mesh.prototype.raycast} renderOrder={ghost ? 2 : 0} />
            {!ghost && (marks.get(i) ?? []).map((pts, k) => <Line key={k} points={pts} color={CLAY} lineWidth={3} toneMapped={false} />)}
          </group>
        );
      })}
      {geos.roof && (
        <group ref={roofRef}>
          <mesh geometry={geos.roof} material={sel !== null ? mats.ghost : mats.roof} castShadow={sel === null} raycast={noRaycast} renderOrder={2} />
        </group>
      )}
    </group>
  );
}

/** The extension in style A "Cardboard" (extension3d/), or the look before it while the address asks for `?ext3d=today`
 *  (a way back until the architect has seen Cardboard; extension3d/style.ts). */
export function Storeys3D(props: Parameters<typeof Storeys3DToday>[0]): ReactElement {
  return extStyle() === "today" ? <Storeys3DToday {...props} /> : <Extension3D {...props} />;
}
