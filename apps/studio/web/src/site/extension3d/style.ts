// The extension's styles in 3D (proposal "3D view of the extension: styles", 2026-12-15): which style the storeys on
// the roof are drawn in. Today's look ("today", src/site/Storeys3D.tsx with src/site/storeys.ts) stays the default; the
// others are prototypes for the architect to choose from, switched by the page's address and kept in the browser's
// storage from then on: `?ext3d=cardboard|massing|plates|lines|today`, the others muted while an apartment shows its
// rooms `?ext3dsel=mute|keep`, the storeys lifted apart `?ext3dx=1|0`. No three.js here (the tests read it).

export type ExtStyle = "today" | "cardboard" | "massing" | "plates" | "lines";
/** While an apartment is selected (its rooms in their colours): the other apartments keep their type colours, or are
 *  muted toward the neutral. */
export type ExtSel = "keep" | "mute";
export type ExtPick = { style: ExtStyle; sel: ExtSel; explode: boolean };

export const EXT_STYLES: { id: ExtStyle; name: string; words: string }[] = [
  { id: "today", name: "Today", words: "walls with their thickness, windows, slabs, the closed core" },
  { id: "cardboard", name: "Cardboard", words: "rooms as boxes of the storey's height in their colour, thin room lines, thick dashed apartment lines; no walls" },
  { id: "massing", name: "Massing", words: "each apartment one volume a storey in its colour, a thin shadow gap between the storeys; no inner walls" },
  { id: "plates", name: "Plates and skin", words: "low room plates on thin floor plates under a light translucent skin of the building" },
  { id: "lines", name: "Line drawing", words: "the storeys as edges only, the colour on the floors" },
];

export const EXT3D_KEY = "stc.studio.ext3d";
const DEFAULT: ExtPick = { style: "today", sel: "keep", explode: false };

const isStyle = (s: string | null): s is ExtStyle => !!s && EXT_STYLES.some((x) => x.id === s);

/** The pick from an address's query and what the storage kept (the query wins and is kept). */
export function readExtPick(search: string, kept: string | null): ExtPick {
  let base: ExtPick = DEFAULT;
  try {
    const k = kept ? (JSON.parse(kept) as Partial<ExtPick>) : null;
    if (k) base = { style: isStyle(k.style ?? null) ? (k.style as ExtStyle) : DEFAULT.style, sel: k.sel === "mute" ? "mute" : "keep", explode: k.explode === true };
  } catch {
    base = DEFAULT;
  }
  const q = new URLSearchParams(search);
  const s = q.get("ext3d");
  const sel = q.get("ext3dsel");
  const x = q.get("ext3dx");
  return {
    style: isStyle(s) ? s : base.style,
    sel: sel === "mute" || sel === "keep" ? sel : base.sel,
    explode: x === "1" ? true : x === "0" ? false : base.explode,
  };
}

let now: ExtPick | null = null;
/** The pick of this page (read once: the address, else the storage; the address's pick is kept). */
export function extPick(): ExtPick {
  if (now) return now;
  if (typeof window === "undefined") return DEFAULT;
  let kept: string | null = null;
  try {
    kept = window.localStorage.getItem(EXT3D_KEY);
  } catch {
    kept = null;
  }
  now = readExtPick(window.location.search, kept);
  try {
    if (now.style === "today" && now.sel === "keep" && !now.explode) window.localStorage.removeItem(EXT3D_KEY);
    else window.localStorage.setItem(EXT3D_KEY, JSON.stringify(now));
  } catch {
    /* no storage: the address only */
  }
  return now;
}
