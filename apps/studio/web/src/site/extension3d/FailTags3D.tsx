// The tags of the apartments that do not comply over the 3D view (failTags.ts): the plan's pill (`.cy-tag`, the same element and words as ui/ComplyLayer.tsx Tags), each
// standing on its apartment's box. Per frame drawn: a tag takes the first place of its apartment the camera sees (over
// its top, else the middle of a facade, the nearest first; seen: no solid face of the extension lies before it); with
// none seen the apartment is behind the building, and the tag stands over its top, see-through (`behind`). The tags
// never cover one another (studio/perfOverlay.ts spreadLabels, as the plan) and stay inside the view's box.
import { useEffect, useMemo, useRef } from "react";
import type { ReactElement } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { labelWidth, spreadLabels } from "../../studio/perfOverlay";
import type { Fail3D } from "./failTags";
import { BEHIND_OPACITY } from "./failTags";

const TAG_H = 18, LINE_DY = 20, EDGE = 8;

export function FailTags3D({ items, groups, shown, hot, onPick }: {
  items: readonly Fail3D[];
  /** the storeys' groups (the anchors are in their frames) */
  groups: { current: (THREE.Group | null)[] };
  /** the storeys drawn */
  shown: ReadonlySet<number>;
  /** the apartment under the pointer: its tag lit */
  hot: string | null;
  onPick: (apartment: string, design: string, shift: boolean) => void;
}): ReactElement {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const els = useRef(new Map<string, HTMLButtonElement>());
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const tags = useMemo(() => items.flatMap((it) => it.words.map((w, i) => ({ key: `${it.apartment}:${i}`, it, i, w }))), [items]);

  const layout = () => {
    const W = gl.domElement.clientWidth, H = gl.domElement.clientHeight;
    // what hides a place: the solid faces of the storeys drawn (the boxes, a selected apartment at detail), not the ghosts
    const solids: THREE.Object3D[] = [];
    for (const i of shown) groups.current[i]?.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o.userData as { see?: string }).see === "solid") solids.push(o); });
    const v = new THREE.Vector3(), ndc = new THREE.Vector2();
    const seen = (p: THREE.Vector3): { x: number; y: number; free: boolean } | null => {
      v.copy(p).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      ndc.set(v.x, v.y);
      ray.setFromCamera(ndc, camera);
      ray.far = Math.max(0, ray.ray.origin.distanceTo(p) - 0.25);
      return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, free: ray.intersectObjects(solids, false).length === 0 };
    };
    const placed: { key: string; x: number; y: number; w: number; h: number; behind: boolean }[] = [];
    const camAt = camera.getWorldPosition(new THREE.Vector3());
    for (const it of items) {
      const g = groups.current[it.storey];
      if (!g || !shown.has(it.storey)) continue;
      const world = it.anchors.map((a) => g.localToWorld(new THREE.Vector3(a[0], a[1], a[2])));
      const order = [world[0], ...world.slice(1).sort((p, q) => p.distanceTo(camAt) - q.distanceTo(camAt))];
      let at: { x: number; y: number; free: boolean } | null = null;
      for (const p of order) { const s = seen(p); if (s?.free) { at = s; break; } }
      const behind = !at;
      at ??= seen(world[0]);
      if (!at || at.x < -40 || at.y < -40 || at.x > W + 40 || at.y > H + 40) continue;
      it.words.forEach((w, i) => {
        const bw = labelWidth(w, 300);
        placed.push({ key: `${it.apartment}:${i}`, x: Math.min(W - bw / 2 - EDGE, Math.max(bw / 2 + EDGE, at!.x)), y: Math.min(H - TAG_H / 2 - EDGE, Math.max(TAG_H / 2 + EDGE, at!.y - (it.picked ? it.words.length - 1 - i : -i) * LINE_DY)), w: bw, h: TAG_H, behind });
      });
    }
    const at = spreadLabels(placed);
    const on = new Set<string>();
    placed.forEach((b, i) => {
      const el = els.current.get(b.key);
      if (!el) return;
      on.add(b.key);
      el.style.display = "";
      el.style.left = `${Math.round(at[i].x)}px`;
      el.style.top = `${Math.round(at[i].y)}px`;
      el.style.opacity = b.behind ? String(BEHIND_OPACITY) : "";
      el.dataset.behind = b.behind ? "1" : "0";
    });
    for (const [k, el] of els.current) if (!on.has(k)) el.style.display = "none";
  };
  // placed with every frame drawn (the camera's moves ask for them); a change of the tags asks for one
  useFrame(layout);
  useEffect(() => {
    invalidate();
    // the tags are mounted by Html a moment after this render: place them once they are there
    const t = window.setTimeout(() => { layout(); invalidate(); }, 60);
    return () => window.clearTimeout(t);
  }, [tags, shown, hot, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Html calculatePosition={() => [0, 0]} zIndexRange={[3, 0]} style={{ pointerEvents: "none" }}>
      <div className="cy-tags cy-tags3d">
        {tags.map((t) => (
          <button
            key={t.key}
            type="button"
            ref={(el) => { if (el) els.current.set(t.key, el); else els.current.delete(t.key); }}
            className={`cy-tag fail${hot === t.it.apartment ? " lit" : ""}`}
            style={{ display: "none" }}
            data-apartment={t.it.apartment}
            title={t.it.title}
            onClick={(e) => { e.stopPropagation(); onPick(t.it.apartment, t.it.design, e.shiftKey); }}
          >
            {t.w}
          </button>
        ))}
      </div>
    </Html>
  );
}
