// View that fits the shapes and their floor copies (her App.tsx fitTransform), and the canvas's own view box.
import { boundingBox, floorStackOffset } from "../building/her";
import type { Shape } from "../building/her";
import { INITIAL_TRANSFORM } from "../building/herCanvas";
import type { ViewerTransform } from "../building/herCanvas";

export function fitTransform(shapes: Shape[], floors: number): ViewerTransform {
  if (shapes.length === 0) return INITIAL_TRANSFORM;
  const points = shapes.flatMap((s) => s.points);
  const box = boundingBox(points);
  const stackHeight = box.maxY - box.minY + floorStackOffset(points) * (floors - 1);
  const width = Math.max(box.maxX - box.minX, 4);
  const height = Math.max(stackHeight, 4);
  return { metresAcross: Math.max(width, height) * 1.35, centerX: (box.minX + box.maxX) / 2, centerY: box.minY + stackHeight / 2 };
}

/** The box the plan takes with its floor copies (as `fitTransform` frames it), in plan metres; null without shapes. */
export function fitBoxOf(shapes: Shape[], floors: number): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (shapes.length === 0) return null;
  const points = shapes.flatMap((s) => s.points);
  const box = boundingBox(points);
  const stackHeight = box.maxY - box.minY + floorStackOffset(points) * (Math.max(1, floors) - 1);
  return { minX: box.minX, minY: box.minY, maxX: box.maxX, maxY: box.minY + stackHeight };
}

/** The view box her Canvas computes from the transform and its pixel size (Canvas.tsx), for overlays drawn on top. */
export function viewBoxOf(t: ViewerTransform, width: number, height: number): [number, number, number, number] {
  const ppm = width / t.metresAcross;
  const metresDown = height / ppm;
  return [t.centerX - t.metresAcross / 2, t.centerY - metresDown / 2, t.metresAcross, metresDown];
}

/** A fit made for the whole plan (`t`, `width` px wide) moved into the free area right of a panel lying over the plan's
 *  left `left` px (H294, finding E: the Building step's tool list covered the plan's left part): the same model box
 *  shown as large in the free width as it was in the whole width, and centred there. `t` itself without a panel, or
 *  when the free area is too narrow to be worth it. */
export function fitBeside(t: ViewerTransform, width: number, left: number): ViewerTransform {
  if (!(width > 0) || !(left > 0) || width - left < width * 0.3) return t;
  const across = (t.metresAcross * width) / (width - left);
  return { ...t, metresAcross: across, centerX: t.centerX - (left * across) / (2 * width) };
}
