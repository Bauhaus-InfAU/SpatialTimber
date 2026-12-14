// The 3D view's look (H356; IN122, IN124, IN125): three styles for the city in 3D, each in the dark and the light theme,
// two looks of the city once a building is picked, and three forms of a tree (drawn the same in the 2D map and in 3D).
// IN124 picked A "Night plan" and "i" (the city steps back in tone, stays solid); IN125 asks for all of them rendered in
// the app, so they stay switchable until the architect confirms: by the page's address (`?look3d=B&after3d=ii&tree=lobes`, kept
// in the browser's storage from then on) or `setLook3d`. The default is what ships. IN127 (the architect: the modelled trunks
// "look like the 1990s") adds how a tree is drawn in 3D, `?tree3d=line|outline|cutout|float`; the 2D crowns stay.
//
// No three.js here: the colours are plain sRGB numbers, so the 2D map (ground.ts) and the tests can use them. The ground's
// colours are the 2D map's own (styles/site.css `--gm-*`, theme.css `--sn-canvas`, `--sn-ink-rgb`), blended over the
// canvas into solid colours, so the plan seen straight down in 3D is the 2D map, colour for colour.

import { LOOK3D_KEY, readKey } from "../studio/storage";

export type LookId = "A" | "B" | "C";
export type AfterId = "i" | "ii";
export type TreeForm = "noise" | "lobes" | "poly";
/** How a tree is drawn in 3D (IN127: stylized, not modelled; the 2D crowns stay as they are). */
export type Tree3d = "line" | "outline" | "cutout" | "float";
/** The 3D crowns: one catalogue of single smooth volumes (IN131; crowns.ts), or the plan's form in 3D (H356, lobes). */
export type CrownSet = "catalogue" | "plan";
export type Look3dPick = { look: LookId; after: AfterId; tree: TreeForm; tree3d: Tree3d; crown: CrownSet };

export const LOOKS: { id: LookId; name: string; words: string }[] = [
  { id: "A", name: "Night plan", words: "dark ground with the plan's streets and plots, dark matte buildings with light edges" },
  { id: "B", name: "Clay", words: "mid-tone matte massing in soft light, the plan's ink for the edges" },
  { id: "C", name: "Lit model", words: "dark ground, light architectural-model buildings, no edges" },
];
export const AFTERS: { id: AfterId; name: string; words: string }[] = [
  { id: "i", name: "Step back", words: "the city stays solid and steps back in tone" },
  { id: "ii", name: "Step back and cut away", words: "as i, and the buildings between the eye and the picked building are cut away near it" },
];
export const TREES: { id: TreeForm; name: string; words: string }[] = [
  { id: "noise", name: "Irregular crown", words: "a crown whose outline wanders a little, different for every tree" },
  { id: "lobes", name: "Lobes", words: "three to five overlapping lobes" },
  { id: "poly", name: "Low-poly", words: "a faceted crown with gently displaced corners on a thin trunk" },
];

export const TREES3D: { id: Tree3d; name: string; words: string }[] = [
  { id: "line", name: "Line trunk", words: "the shaded crown on a trunk drawn as one thin line in the edge colour" },
  { id: "outline", name: "Drawn crown", words: "a flat matte crown with an outline, drawn like the buildings, on a line trunk" },
  { id: "cutout", name: "Cut-out", words: "a flat silhouette that always faces the eye, like the cut-out trees of a collage" },
  { id: "float", name: "Floating canopy", words: "a crown with no trunk, floating at its height over a small dark disc on the ground" },
];

/** What ships until the architect confirms on the page (IN124: A and i; the tree: H356's recommendation; IN130: the architect's pick
 *  (b), the drawn crown on a line trunk; IN131: the catalogue of single-volume crowns). */
export const LOOK3D_DEFAULT: Look3dPick = { look: "A", after: "i", tree: "lobes", tree3d: "outline", crown: "catalogue" };

const KEY = LOOK3D_KEY;   // studio/storage.ts: a pick kept under the old name is taken over
const isLook = (v: unknown): v is LookId => v === "A" || v === "B" || v === "C";
const isAfter = (v: unknown): v is AfterId => v === "i" || v === "ii";
const isTree = (v: unknown): v is TreeForm => v === "noise" || v === "lobes" || v === "poly";
const isTree3d = (v: unknown): v is Tree3d => v === "line" || v === "outline" || v === "cutout" || v === "float";
const isCrown = (v: unknown): v is CrownSet => v === "catalogue" || v === "plan";

/** The pick from an address's query and the stored one (the query first; anything unknown falls back to the default). */
export function readLook3d(query: string, stored: string | null): Look3dPick {
  let s: Partial<Look3dPick> = {};
  try { s = stored ? (JSON.parse(stored) as Partial<Look3dPick>) : {}; } catch { s = {}; }
  const q = new URLSearchParams(query);
  const look = q.get("look3d") ?? s.look, after = q.get("after3d") ?? s.after, tree = q.get("tree") ?? s.tree, tree3d = q.get("tree3d") ?? s.tree3d, crown = q.get("crown") ?? s.crown;
  return {
    look: isLook(look) ? look : LOOK3D_DEFAULT.look, after: isAfter(after) ? after : LOOK3D_DEFAULT.after, tree: isTree(tree) ? tree : LOOK3D_DEFAULT.tree,
    tree3d: isTree3d(tree3d) ? tree3d : LOOK3D_DEFAULT.tree3d, crown: isCrown(crown) ? crown : LOOK3D_DEFAULT.crown,
  };
}

let current: Look3dPick | null = null;
const listeners = new Set<() => void>();
/** The pick in force on this page (read once from the address and the storage). */
export function look3d(): Look3dPick {
  if (current) return current;
  if (typeof window === "undefined") return (current = { ...LOOK3D_DEFAULT });
  let stored: string | null = null;
  stored = readKey(KEY);
  current = readLook3d(window.location.search, stored);
  try { if (/[?&](look3d|after3d|tree|tree3d|crown)=/.test(window.location.search)) window.localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode */ }
  return current;
}
/** Change the pick (kept in the storage) and tell the views. */
export function setLook3d(p: Partial<Look3dPick>): void {
  current = { ...look3d(), ...p };
  try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode */ }
  listeners.forEach((f) => f());
}
export function onLook3d(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

// ── colours ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type RGB = [number, number, number];   // sRGB, 0 to 1

/** A CSS colour (#rgb, #rrggbb, rgb(), rgba()) as sRGB and its alpha. */
export function parseCss(c: string): { rgb: RGB; a: number } {
  const s = c.trim();
  if (s.startsWith("#")) {
    const h = s.length === 4 ? s.slice(1).split("").map((x) => x + x).join("") : s.slice(1, 7);
    return { rgb: [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255], a: 1 };
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(",").map((x) => parseFloat(x));
    return { rgb: [p[0] / 255, p[1] / 255, p[2] / 255], a: p.length > 3 ? p[3] : 1 };
  }
  // "r, g, b" as in --sn-ink-rgb
  const p = s.split(",").map((x) => parseFloat(x));
  if (p.length >= 3 && p.every((x) => Number.isFinite(x))) return { rgb: [p[0] / 255, p[1] / 255, p[2] / 255], a: 1 };
  return { rgb: [0.5, 0.5, 0.5], a: 1 };
}
/** `top` with alpha `a` over `under`: the solid colour a canvas shows. */
export const over = (top: RGB, a: number, under: RGB): RGB => [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a)];
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const hexOf = (c: RGB): string => "#" + c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0")).join("");

/** The 2D map's tokens as the page has them (the same names as GroundMap's `readTheme`). */
export type MapTokens = { bg: string; ink: string; street: string; walk: string; green: string; tree: string; dark: boolean };

/** The ground of the 3D view: the 2D map's colours made solid over the canvas (variant G's layers, ground.ts). */
export type Ground3d = {
  bg: RGB; walk: RGB; green: RGB; street: RGB; park: RGB; cycle: RGB; rail: RGB;
  /** the dashed plot lines (2D: ink at 0.3, 1 px, 1.5 m dash, 1 m gap) */
  plot: RGB; plotA: number;
  /** the building outline of the 2D map (ink at 0.5 or 0.55), where the edges meet the plan */
  outline: RGB; outlineA: number;
  /** the 2D map's crown fill over the canvas */
  tree2d: RGB;
  ink: RGB;
};
export function groundColours(t: MapTokens): Ground3d {
  const bg = parseCss(t.bg).rgb, ink = parseCss(t.ink).rgb;
  const solid = (css: string, under: RGB) => { const c = parseCss(css); return over(c.rgb, c.a, under); };
  const street = solid(t.street, bg);
  return {
    bg, ink,
    walk: solid(t.walk, bg), green: solid(t.green, bg), street,
    park: over(ink, 0.07, street), cycle: over(ink, 0.07, street), rail: over(ink, 0.14, street),
    plot: ink, plotA: 0.3,
    outline: ink, outlineA: t.dark ? 0.5 : 0.55,
    tree2d: solid(t.tree, bg),
  };
}

/** A style's buildings and trees in one theme: walls and roofs (roofs a touch lighter), the same when the city steps
 *  back after a pick (`*Back`), the edges (ink, alpha 0 for none), the light (how much darker a wall turned from the
 *  sun is, `side`; the darkening at the foot of a wall, `ao`), the trees, and the picked building (the accent). */
export type Palette = {
  wall: RGB; roof: RGB; wallBack: RGB; roofBack: RGB;
  edge: RGB; edgeA: number; edgeBackA: number;
  side: number; ao: number;
  crown: RGB; crownBack: RGB; trunk: RGB;
  pickWall: RGB; pickRoof: RGB; pickEdge: RGB;
  /** a selection that fails the building checks (variant A, 2026-12-14): walls, roof, the roof's hatch, edges */
  offWall: RGB; offRoof: RGB; offHatch: RGB; offEdge: RGB;
  hover: number;
};
const H = (h: string): RGB => parseCss(h).rgb;
const ACCENT = { pickWall: H("#C7704F"), pickRoof: H("#F0A88E"), pickEdge: H("#2B1A12") };
/** A selected building that cannot be built on (variant A, 2026-12-14): a warm grey that reads as "off" on the dark
 *  and the light ground, its roof hatched at 45 degrees in a darker line (HATCH), its edges dark.
 *  TO BE REPLACED by ui's export (the design system is asked for a SITE_3D palette with pick and unavailable values for
 *  both themes): then this constant is the one line that changes. */
export const UNAVAILABLE_3D = {
  dark: { offWall: "#6F6A62", offRoof: "#8C867B", offHatch: "#4A4640", offEdge: "#141413" },
  light: { offWall: "#A29C91", offRoof: "#BEB8AD", offHatch: "#7E786E", offEdge: "#2B2A26" },
} as const;
const unavailable = (dark: boolean) => {
  const u = UNAVAILABLE_3D[dark ? "dark" : "light"];
  return { offWall: H(u.offWall), offRoof: H(u.offRoof), offHatch: H(u.offHatch), offEdge: H(u.offEdge) };
};
/** The hatch on the roof of a selection that cannot be built on: lines at 45 degrees `step` metres apart, `width` of a
 *  step wide; faded out where the lines would be finer than a pixel. */
export const HATCH = { step: 1.25, width: 0.1 };

export function palette(look: LookId, dark: boolean): Palette {
  return { ...lookPalette(look, dark), ...unavailable(dark) };
}

function lookPalette(look: LookId, dark: boolean): Omit<Palette, "offWall" | "offRoof" | "offHatch" | "offEdge"> {
  if (look === "A")
    return dark
      ? { wall: H("#2B2A26"), roof: H("#3B3934"), wallBack: H("#22211E"), roofBack: H("#2C2B27"), edge: H("#ECE9E1"), edgeA: 0.36, edgeBackA: 0.2, side: 0.16, ao: 0.62, crown: H("#3F4B37"), crownBack: H("#323A2D"), trunk: H("#2E2A24"), ...ACCENT, hover: 0.12 }
      : { wall: H("#DEDAD0"), roof: H("#EDEAE3"), wallBack: H("#E6E3DB"), roofBack: H("#F1EFEA"), edge: H("#141413"), edgeA: 0.42, edgeBackA: 0.22, side: 0.12, ao: 0.78, crown: H("#A9B78F"), crownBack: H("#C3CCB1"), trunk: H("#8C8273"), ...ACCENT, hover: -0.08 };
  if (look === "B")
    return dark
      ? { wall: H("#77726A"), roof: H("#9A9488"), wallBack: H("#4E4B45"), roofBack: H("#625E57"), edge: H("#1A1917"), edgeA: 0.5, edgeBackA: 0.35, side: 0.2, ao: 0.6, crown: H("#69755A"), crownBack: H("#535C48"), trunk: H("#4A4136"), ...ACCENT, hover: 0.12 }
      : { wall: H("#B8B1A4"), roof: H("#CFC9BD"), wallBack: H("#CBC5BA"), roofBack: H("#DCD7CE"), edge: H("#141413"), edgeA: 0.45, edgeBackA: 0.28, side: 0.18, ao: 0.68, crown: H("#8E9B76"), crownBack: H("#A9B297"), trunk: H("#6E6252"), ...ACCENT, hover: -0.1 };
  return dark
    ? { wall: H("#CFC9BC"), roof: H("#ECE8DF"), wallBack: H("#8E897F"), roofBack: H("#A6A196"), edge: H("#141413"), edgeA: 0, edgeBackA: 0, side: 0.24, ao: 0.62, crown: H("#7D8A6A"), crownBack: H("#5D6650"), trunk: H("#5A5045"), ...ACCENT, hover: -0.12 }
    : { wall: H("#E9E5DD"), roof: H("#FFFFFF"), wallBack: H("#F0EDE6"), roofBack: H("#FAF8F4"), edge: H("#141413"), edgeA: 0, edgeBackA: 0, side: 0.22, ao: 0.72, crown: H("#B4C09D"), crownBack: H("#C9D0B9"), trunk: H("#9A8E7E"), ...ACCENT, hover: -0.08 };
}

/** The 3D view's fog: beyond `near` metres (on the ground) from the point the view looks at the city goes into the
 *  ground's colour, fully at `far`; it hides where the loaded city and the map end (IN123: the city loads around the view). */
export const FOG = { near: 320, far: 620 };
/** The cut-away (after "ii"): buildings within `pad` metres of the line from the eye to the picked building, and in front
 *  of it, are cut away by a screen-door pattern (no sorting, the city stays opaque). */
export const CUT = { pad: 7, soft: 6, keep: 0.12 };
