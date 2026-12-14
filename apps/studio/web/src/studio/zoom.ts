// A picture of the design sheet shown large (H099; 2026-10-20: "would it be able to have something what can be
// clicked on and displayed fully if there is not enough space in the sheet preview?"). Every picture of the sheet
// belongs to a block (the inputs, the attempts, the result, the walls options, the report's pictures, a plan's details);
// a click opens it over the sheet at the largest size that fits the window, Esc or a click outside closes it, the arrow
// keys step to the next and previous picture of the same block (in the order the sheet shows them; no wrap at the ends).
// The rules here, the overlay in ui/PictureZoom.tsx.

/** The picture shown large: its block and its id (one per picture on the page). */
export type ZoomAt = { block: string; id: string } | null;

export type ZoomAction = { type: "open"; block: string; id: string } | { type: "close" } | { type: "step"; dir: 1 | -1; ids: readonly string[] };

/** What a key does while a picture is shown large: Esc closes, the left and right arrows step. */
export function zoomKey(key: string): "close" | "prev" | "next" | null {
  if (key === "Escape" || key === "Esc") return "close";
  if (key === "ArrowLeft") return "prev";
  if (key === "ArrowRight") return "next";
  return null;
}

/** The neighbour of `id` in `ids` one step in `dir`, or null at an end or when `id` is not listed. */
export function stepIn(ids: readonly string[], id: string, dir: 1 | -1): string | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const j = i + dir;
  return j >= 0 && j < ids.length ? ids[j] : null;
}

/** Where `id` stands in its block: its place counted from 1, the count, and whether a step back or on is possible. */
export function placeIn(ids: readonly string[], id: string): { n: number; of: number; prev: boolean; next: boolean } {
  const i = ids.indexOf(id);
  return { n: i + 1, of: ids.length, prev: i > 0, next: i >= 0 && i < ids.length - 1 };
}

/** The state of the overlay: open on a picture, closed, or stepped within the block (a step past an end stays). */
export function zoomReduce(at: ZoomAt, a: ZoomAction): ZoomAt {
  if (a.type === "open") return { block: a.block, id: a.id };
  if (a.type === "close") return null;
  if (!at) return null;
  const to = stepIn(a.ids, at.id, a.dir);
  return to ? { block: at.block, id: to } : at;
}

/** The overlay's room for the picture in a window of `w` by `h` pixels: the window less the backdrop's margin, the
 *  frame's padding and the caption's lines below the picture; never below 80 px. */
export const ZOOM_SPACE = { margin: 24, padding: 12, caption: 76 } as const;
export function bigFrame(w: number, h: number): [number, number] {
  const { margin, padding, caption } = ZOOM_SPACE;
  return [Math.max(80, Math.floor(w - 2 * margin - 2 * padding)), Math.max(80, Math.floor(h - 2 * margin - 2 * padding - caption))];
}

/** The size an image of `nw` by `nh` pixels is shown at in a frame of `W` by `H`: the largest that fits, aspect kept. */
export function fitSize(nw: number, nh: number, W: number, H: number): [number, number] {
  if (!(nw > 0 && nh > 0)) return [W, H];
  const s = Math.min(W / nw, H / nh);
  return [Math.round(nw * s), Math.round(nh * s)];
}

/** A picture's name for its caption: the file of a job picture's `path`, or the last part of its address. */
export function pictureName(src: string): string {
  let path = src;
  try {
    const u = new URL(src, "http://page.invalid/");
    path = u.searchParams.get("path") ?? u.pathname;
  } catch {
    // an address the URL parser does not take: as it is
  }
  return path.split("/").filter(Boolean).pop() ?? src;
}
