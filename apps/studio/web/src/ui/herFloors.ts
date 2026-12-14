// Her canvas's floors under the floor selector (IN97, H333): her Canvas (vendor, unchanged) draws floor f of the stack as
// a group `g.floor` moved down by its `transform` attribute. The studio does not edit her code, so the floors not shown
// are hidden, and while the selector's pose moves they are moved and cut to the band, by the groups' and the drawing's
// own style (a CSS transform wins over the attribute). Nothing is set when `look` is null.
import { useLayoutEffect } from "react";
import type { RefObject } from "react";

export type HerFloorsLook = {
  /** the drawing's clip-path (only while the pose moves: a clipped drawing takes no presses outside its band) */
  clip: string | null;
  /** a floor (0 the first) not drawn */
  hide: (i: number) => boolean;
  /** a floor's CSS transform, else its own */
  move?: (i: number) => string | null;
};

export function useHerFloors(host: RefObject<HTMLElement | null>, look: HerFloorsLook | null): void {
  // after every render: her canvas may have drawn its groups anew
  useLayoutEffect(() => {
    const svg = host.current?.querySelector<SVGSVGElement>("svg.viewer-grid");
    if (!svg) return;
    svg.style.clipPath = look?.clip ?? "";
    svg.querySelectorAll<SVGGElement>(":scope > g.floor").forEach((g, i) => {
      g.style.display = look?.hide(i) ? "none" : "";
      g.style.transform = look?.move?.(i) ?? "";
    });
  });
}
