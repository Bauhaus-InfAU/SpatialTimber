// The colours of the extension in 3D (proposal "3D view of the extension: styles"): one rule for every style, after the
// old demonstrator's three colour modes. By default every apartment in its type's colour (the program fit, as the plan
// at the apartments' level); an apartment selected shows its rooms in their function colours (the others keep their
// type colours, or are muted: `ExtSel`); a measure shown in the Performance panel (its paint, ui/MeasurePaint.tsx)
// overrides both: every room or apartment with a value on the oat to clay ramp, the rest neutral.
// Every colour is a value of @spatialtimber/ui (plan.ts, site3d.ts) or of the site view's own palette (look3d.ts, the
// city's edges); a mix of two of them is named where it is made. Pure: no React, no three.
import { MEASURE_RAMP, ROOM_COLOUR_DARK, ROOM_COLOUR_LIGHT, SITE_3D, rampColour, roomGroup } from "@spatialtimber/ui";
import type { Paint, PaintUnit } from "../../studio/perfBrush";
import type { SelectionItem } from "../../studio/contract";
import { palette } from "../look3d";
import type { ExtSel } from "./style";

export type ColourMode = "type" | "rooms" | "measure";

const hex2 = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: readonly number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
/** `a` mixed toward `b` by k (0 a, 1 b), in sRGB, as plan.css's color-mix does. */
export const mixHex = (a: string, b: string, k: number): string => {
  const x = hex2(a), y = hex2(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * k));
};
const rgbHex = (c: readonly [number, number, number]) => toHex([c[0] * 255, c[1] * 255, c[2] * 255]);

/** The neutrals and lines of a theme. */
export type ExtNeutrals = {
  dark: boolean;
  /** a corridor, a floor plate */
  corridor: string;
  /** the core's floor (clay 18 % over the canvas, as in the plan) */
  core: string;
  /** a room or apartment the colour mode leaves out (no value of the measure) */
  other: string;
  /** the stair's flights and landings: a light card in both themes, like a model's */
  stair: string;
  /** the city's edges (look A): the building's own silhouette */
  edge: string;
  edgeA: number;
  /** the thin room lines on the coloured fills: the ink */
  line: string;
  lineA: number;
  /** the thick dashed apartment lines */
  dash: string;
  /** the selection (the clay of the picked building's lines) */
  clay: string;
  /** the translucent skin (Plates and skin) */
  skin: string;
  /** Massing: the slab in the shadow gap between the storeys (the city's wall in the dark, --st-gray-2 in the light) */
  gapTone: string;
};

export function neutrals(dark: boolean): ExtNeutrals {
  const R = dark ? ROOM_COLOUR_DARK : ROOM_COLOUR_LIGHT;
  const pal = palette("A", dark);
  const ink = rgbHex(palette("A", false).edge);
  return {
    dark,
    corridor: R.corridor,
    core: R.core,
    other: R.other,
    stair: ROOM_COLOUR_LIGHT.corridor,
    edge: rgbHex(pal.edge),
    edgeA: dark ? 0.55 : 0.5,
    line: ink,
    lineA: dark ? 0.55 : 0.42,
    dash: dark ? rgbHex(pal.edge) : ink,
    clay: SITE_3D[dark ? "dark" : "light"].pick.line,
    skin: dark ? rgbHex(pal.edge) : ROOM_COLOUR_LIGHT.corridor,
    gapTone: dark ? rgbHex(pal.wall) : SITE_3D.light.unavailable.wall,
  };
}

/** How strongly a muted apartment leans to the neutral ("other"): a request to ui for a 3D mute rule. */
export const MUTE_K = 0.72;

export type Colours = {
  mode: ColourMode;
  N: ExtNeutrals;
  /** the apartment's colour as one volume (Massing; an apartment without rooms) */
  apartment: (apt: string) => string;
  /** a room's colour in its apartment */
  room: (apt: string, room: { key: string; type: string }) => string;
  /** whether the apartment's rooms are shown in their own colours (rooms mode, the selected ones) */
  opened: (apt: string) => boolean;
  /** the apartments selected */
  selected: ReadonlySet<string>;
};

/** The paint's units by apartment: per room key its unit, "all" for the apartment as a whole. */
function byApartment(p: Paint): Map<string, { all: PaintUnit | null; rooms: Map<string, PaintUnit> }> {
  const out = new Map<string, { all: PaintUnit | null; rooms: Map<string, PaintUnit> }>();
  for (const u of p.units) {
    const cur = out.get(u.apartment) ?? { all: null, rooms: new Map<string, PaintUnit>() };
    if (u.room === null) cur.all = u;
    else cur.rooms.set(u.room, u);
    out.set(u.apartment, cur);
  }
  return out;
}
const unitColour = (u: PaintUnit): string => (u.miss ? MEASURE_RAMP[MEASURE_RAMP.length - 1] : rampColour(u.t));

/** The colours of one picture: the apartments' type colours (`typeOf`: an apartment's colour as the floor's layout
 *  gives it, ui's TYPE_COLOUR), the selection, the measure's paint, the theme and how the others show while one is open. */
export function colours(a: { dark: boolean; typeOf: (apt: string) => string | null; selection: readonly SelectionItem[]; paint: Paint | null; sel: ExtSel }): Colours {
  const N = neutrals(a.dark);
  // the rooms in 3D in the light theme's room colours in both themes: the model is lit like the city's, its type
  // colours are one set for both themes too (the dark theme's room colours are made for the dark canvas: on the
  // model they read as holes); a question to ui: a room set for 3D
  const selected = new Set(a.selection.map((s) => s.apartment));
  const typeColour = (apt: string) => a.typeOf(apt) ?? N.other;
  if (a.paint && a.paint.units.length) {
    const by = byApartment(a.paint);
    const apartment = (apt: string) => {
      const x = by.get(apt);
      if (!x) return N.other;
      if (x.all) return unitColour(x.all);
      // an apartment measured room by room, as one volume: its worst room
      const worst = [...x.rooms.values()].sort((p, q) => q.t - p.t)[0];
      return worst ? unitColour(worst) : N.other;
    };
    const room = (apt: string, r: { key: string; type: string }) => {
      const x = by.get(apt);
      const u = x?.rooms.get(r.key) ?? x?.all ?? null;
      return u ? unitColour(u) : N.other;
    };
    return { mode: "measure", N, apartment, room, opened: (apt) => !!by.get(apt)?.rooms.size, selected };
  }
  if (selected.size) {
    const others = (apt: string) => (a.sel === "mute" ? mixHex(typeColour(apt), N.other, MUTE_K) : typeColour(apt));
    return {
      mode: "rooms",
      N,
      apartment: (apt) => (selected.has(apt) ? typeColour(apt) : others(apt)),
      room: (apt, r) => (selected.has(apt) ? ROOM_COLOUR_LIGHT[roomGroup(r.type)] : others(apt)),
      opened: (apt) => selected.has(apt),
      selected,
    };
  }
  return { mode: "type", N, apartment: typeColour, room: (apt) => typeColour(apt), opened: () => false, selected };
}

/** A face's colour under the scene's flat light, as the city's (look3d.ts `side`): a top in full, a side darker by the
 *  share `side` the more it turns from the light (from the south-west, as the site's sun). */
export function shade(hex: string, n: readonly [number, number, number], side: number): [number, number, number] {
  const c = hex2(hex).map((v) => v / 255);
  if (n[1] > 0.5) return c as [number, number, number];
  if (n[1] < -0.5) return c.map((v) => v * (1 - side * 1.4)) as [number, number, number];
  const L = [-0.6, 0, 0.8];
  const l = Math.hypot(L[0], L[2]);
  const d = (n[0] * L[0] + n[2] * L[2]) / l;     // 1 facing the light, -1 away
  const k = 1 - side * (0.55 - 0.45 * d);
  return c.map((v) => v * k) as [number, number, number];
}
