// The floor selector's state and its eased change (IN97, H333; studio/floorView.ts): the pick (a floor or all), the pose
// shown now, and whether it is moving. The page holds one for both canvases, so a step change keeps the floor shown.
import { useEffect, useRef, useState } from "react";
import { ROLL_MS, clampPick, lerpPose, poseOf, samePose } from "../studio/floorView";
import type { FloorPick, FloorPose } from "../studio/floorView";

export type FloorView = {
  /** the pick within the floors there are */
  pick: FloorPick;
  setPick: (p: FloorPick) => void;
  /** the pose shown now (eased towards the pick's) */
  pose: FloorPose;
  /** the pose is moving */
  rolling: boolean;
  /** the floors in the stack */
  n: number;
};

/** `n` the floors of the building, `withMap` the plan has a map (then floor 1 at first, IN97; else all, as before). */
export function useFloorView(n: number, withMap: boolean): FloorView {
  const [chosen, setChosen] = useState<FloorPick | null>(null);
  const pick = clampPick(chosen ?? (withMap ? 0 : "all"), n);
  const target = poseOf(pick, n);
  const [pose, setPose] = useState<FloorPose>(target);
  const [rolling, setRolling] = useState(false);
  const shown = useRef(pose);
  shown.current = pose;
  const key = `${target.f}|${target.a}|${target.b}|${target.map}`;
  useEffect(() => {
    const from = shown.current, to = poseOf(pick, n);
    if (samePose(from, to)) return;
    // no motion asked for: the pose at once
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPose(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    setRolling(true);
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ROLL_MS);
      setPose(t >= 1 ? to : lerpPose(from, to, t));
      if (t < 1) raf = requestAnimationFrame(step);
      else setRolling(false);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      setRolling(false);
    };
    // the target's numbers name it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { pick, setPick: setChosen, pose, rolling, n };
}
