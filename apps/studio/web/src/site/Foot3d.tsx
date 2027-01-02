/** @jsxRuntime automatic */
// The foot of the 3D view (ui APP_RULES.md 16, 17): the plan's row at the plan's place, with what a view in perspective
// has of it: north, which turns with the camera. No scale (none holds over the picture) and no zoom pill (the 3D view has
// no zoom or Fit command). The camera is read where the pictures are drawn and north told to the mark alone, by the whole
// degree, so turning the view draws neither the scene's React tree nor its cards again.
import { useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasFoot } from "@spatialtimber/ui";
import { FOOT_PX } from "../ui/canvasHost";
import { viewNorthDeg } from "./plan";

let now: number | null = null;
const listeners = new Set<() => void>();
const north = (): number | null => now;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** North on the screen now; the mark hears it when it turned by a whole degree. */
export function tellNorth(deg: number): void {
  const d = Math.round(deg) % 360;
  if (d === now) return;
  now = d;
  listeners.forEach((l) => l());
}

/** Inside the 3D canvas, after the scene: reads the camera of every picture drawn. */
export function NorthWatch(): null {
  useFrame((st) => tellNorth(viewNorthDeg(st.camera.quaternion)));
  return null;
}

export function Foot3d() {
  return (
    <div className="ss-foot st-zc" style={{ "--st-foot": `${FOOT_PX}px` } as CSSProperties}>
      <CanvasFoot foot="strip" north={useSyncExternalStore(subscribe, north, north)} />
    </div>
  );
}
