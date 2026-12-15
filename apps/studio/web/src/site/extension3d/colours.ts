// The colours of the extension in 3D, style A "Cardboard" (ui's EXTENSION_3D), after the old demonstrator's three colour
// modes. By default every apartment in its type's colour (the program fit, as the plan at the apartments' level). One or
// more apartments selected: their rooms in the room colours, everything else (the other apartments, the corridors, the
// cores) ghosts as in the old demonstrator (EXTENSION_3D ghost: faces in their own colour near transparent, room edges
// light; a selection hides no storey, build.ts storeysShown). A measure shown in the Performance panel (its paint,
// ui/MeasurePaint.tsx) overrides both: every room or apartment with a value on the oat to clay ramp (good clay, poor
// oat, as the plan and the Archive read it; the project lead, 2026-12-15), a room the measure
// leaves out in an apartment it measures a ghost (as the plan fades it), an apartment without any value missing; with
// apartments selected the others are ghosts in their measure colours. A place
// in the floor plan without an apartment (no type colour) is missing too: no face, a drifting hatch (build.ts,
// Extension3D.tsx). Every line is a darker hue of its own face (`roomLine3D`). Pure: no React, no three.
import { EXTENSION_3D, MEASURE_NONE, rampColour, roomGroup, roomLine3D } from "@spatialtimber/ui";
import type { Extension3DTheme, Site3DState } from "@spatialtimber/ui";
import { goodness } from "../../studio/perfBrush";
import type { Paint, PaintUnit } from "../../studio/perfBrush";
import type { SelectionItem } from "../../studio/contract";

export type ColourMode = "type" | "rooms" | "measure" | "walls";
/** How a face is drawn: in its colour, faded (a ghost: the rest while an apartment is selected; a room a measure leaves out), or
 *  missing (no face, the hatch). */
export type Look = "solid" | "faded" | "dim" | "missing";
/** A face's colour and its line's (a ghost keeps its face colour, drawn at EXTENSION_3D ghost.faceOpacity; its edges in
 *  ghost.edge). */
export type Face = { col: string; line: string; look: Look };

export type Colours = {
  mode: ColourMode;
  dark: boolean;
  T: Extension3DTheme;
  /** an apartment drawn as one box (no rooms drawn for it) */
  apartment: (apt: string) => Face;
  /** a room in its apartment */
  room: (apt: string, room: { key: string; type: string }) => Face;
  /** the cores and corridors: white (the floor cards, the treads, the lift's shaft), faded while an apartment is selected */
  shared: (part?: "floor" | "tread" | "shaft") => Face;
  /** the apartments selected */
  selected: ReadonlySet<string>;
  /** an apartment with a type colour (not a place the mix left without one: that one is missing) */
  typed: (apt: string) => boolean;
};

/** A face in its colour, or a ghost (its own colour, the ghost's edge), or dimmed (a value outside the band lit in the
 *  panel: its colour at EXTENSION_3D analysis.dimOpacity, the ghost's edge). */
export function face(col: string, look: Look, T: Extension3DTheme, line = roomLine3D(col)): Face {
  return look === "faded" || look === "dim" ? { col, line: T.ghost.edge, look } : { col, line, look };
}
const MISSING = (T: Extension3DTheme): Face => ({ col: T.missing.hatch, line: T.missing.edge, look: "missing" });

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
/** A unit's colour on the measure ramp: good clay, poor oat (`u.t` runs from good to bad, so the ramp takes its
 *  goodness); one that misses its target stands at the ramp's poor end. */
export const unitColour = (u: PaintUnit): string => rampColour(u.miss ? 0 : goodness(u.t));

/** The colours of one picture: the apartments' type colours (`typeOf`: an apartment's colour as the floor's layout gives
 *  it, ui's TYPE_COLOUR; null for a place without an apartment), the selection, the measure's paint, the theme. */
export function colours(a: {
  dark: boolean;
  typeOf: (apt: string) => string | null;
  selection: readonly SelectionItem[];
  paint: Paint | null;
  /** the units the panel lights (a hovered or held band, the brush): the measure's other values are dimmed */
  lit?: readonly { apartment: string; room: string | null }[] | null;
  /** the Walls utilisation shown: the carrying walls are drawn (Extension3D.tsx), every room a ghost under them */
  walls?: boolean;
}): Colours {
  const T = EXTENSION_3D[a.dark ? "dark" : "light"];
  const selected = new Set(a.selection.map((s) => s.apartment));
  const isTyped = (apt: string) => a.typeOf(apt) !== null;
  const white = (look: Look) => (part: "floor" | "tread" | "shaft" = "floor") => face(T.core[part], look, T, T.core.line);
  const typed = (apt: string, look: Look = "solid"): Face => {
    const t = a.typeOf(apt);
    return t ? face(t, look, T) : look === "faded" ? white("faded")() : MISSING(T);
  };
  if (a.walls) {
    // the walls carry the picture: the rooms, cores and corridors ghosts (at analysis.roomsUnderWalls, Extension3D.tsx)
    // in ui's neutral, not their type colours (the project lead, 2026-12-16: no room colour under an analysis)
    const g = (apt: string): Face => (isTyped(apt) ? face(MEASURE_NONE, "faded", T) : typed(apt, "faded"));
    return { mode: "walls", dark: a.dark, T, apartment: g, room: g, shared: white("faded"), selected, typed: isTyped };
  }
  if (a.paint && a.paint.units.length) {
    const by = byApartment(a.paint);
    // a band lit in the panel: the values outside it dimmed
    const lit = a.lit ? new Set(a.lit.map((u) => `${u.apartment}|${u.room ?? ""}`)) : null;
    const isLit = (apt: string, room: string | null) => !lit || lit.has(`${apt}|`) || (room !== null && lit.has(`${apt}|${room}`)) || (room === null && [...lit].some((k) => k.startsWith(`${apt}|`)));
    const dimIf = (apt: string, room: string | null, f: Face): Face => (f.look === "solid" && !isLit(apt, room) ? face(f.col, "dim", T, f.line) : f);
    // apartments selected under a measure: they keep their values, the rest are ghosts in theirs
    const ghost = (apt: string) => selected.size > 0 && !selected.has(apt);
    const fadeIf = (apt: string, f: Face): Face => (!ghost(apt) ? f : f.look === "solid" || f.look === "dim" ? face(f.col, "faded", T, f.line) : f.look === "missing" ? white("faded")() : f);
    const apartment = (apt: string): Face => fadeIf(apt, dimIf(apt, null, apartment0(apt)));
    const apartment0 = (apt: string): Face => {
      const x = by.get(apt);
      if (!x) return MISSING(T);
      if (x.all) return face(unitColour(x.all), "solid", T);
      // an apartment measured room by room, drawn as one box: its worst room
      const worst = [...x.rooms.values()].sort((p, q) => q.t - p.t)[0];
      return worst ? face(unitColour(worst), "solid", T) : MISSING(T);
    };
    const room = (apt: string, r: { key: string; type: string }): Face => fadeIf(apt, dimIf(apt, r.key, room0(apt, r)));
    const room0 = (apt: string, r: { key: string; type: string }): Face => {
      const x = by.get(apt);
      if (!x) return MISSING(T);
      const u = x.rooms.get(r.key) ?? x.all;
      // a room the measure leaves out (a bathroom under Daylight): a ghost in ui's neutral, as the plan's ground
      return u ? face(unitColour(u), "solid", T) : face(MEASURE_NONE, "faded", T);
    };
    return { mode: "measure", dark: a.dark, T, apartment, room, shared: white(selected.size ? "faded" : "solid"), selected, typed: isTyped };
  }
  if (selected.size) {
    return {
      mode: "rooms",
      dark: a.dark,
      T,
      apartment: (apt) => typed(apt, selected.has(apt) ? "solid" : "faded"),
      room: (apt, r) => {
        if (!selected.has(apt)) return typed(apt, "faded");
        const g = roomGroup(r.type);
        return face(T.room[g], "solid", T, T.roomLine[g]);
      },
      shared: white("faded"),
      selected,
      typed: isTyped,
    };
  }
  // a type pointed at in the panel's Program fit: its apartments stay, the other types are dimmed
  const hot = a.lit && a.lit.length ? new Set(a.lit.map((u) => u.apartment)) : null;
  const look = (apt: string): Look => (hot && !hot.has(apt) ? "dim" : "solid");
  return { mode: "type", dark: a.dark, T, apartment: (apt) => typed(apt, look(apt)), room: (apt) => typed(apt, look(apt)), shared: white("solid"), selected, typed: isTyped };
}

/** The measure's unit at an apartment or a room (a room's own unit, else its apartment's): its value in words and its
 *  colour on the ramp, for the hover label; null where the measure has no value. */
export function unitAt(p: Paint | null, apt: string, room: string | null): { words: string; colour: string } | null {
  if (!p) return null;
  const u = (room !== null ? p.units.find((x) => x.apartment === apt && x.room === room) : null) ?? p.units.find((x) => x.apartment === apt && x.room === null);
  return u ? { words: u.words ?? "", colour: unitColour(u) } : null;
}

/** The dashed apartment line's colour: white in both themes (EXTENSION_3D apartmentLine, as the old demonstrator's), its
 *  gaps empty. */
export const dashColour = (T: Extension3DTheme): string => T.apartmentLine.colour;

const hex2 = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];

/** A face's colour under the scene's flat light, as the city's (look3d.ts `side`): a top in full, a side darker by the
 *  share `side` the more it turns from the light (from the south-west, as the site's sun). sRGB 0..1. */
export function shade(hex: string, n: readonly [number, number, number], side: number): [number, number, number] {
  const c = hex2(hex);
  if (n[1] > 0.5) return c;
  if (n[1] < -0.5) return c.map((v) => v * (1 - side * 1.4)) as [number, number, number];
  const L = [-0.6, 0, 0.8];
  const l = Math.hypot(L[0], L[2]);
  const d = (n[0] * L[0] + n[2] * L[2]) / l;     // 1 facing the light, -1 away
  const k = 1 - side * (0.55 - 0.45 * d);
  return c.map((v) => v * k) as [number, number, number];
}

/** The base building's colours by state (the architect, 2026-12-15): light once an extension stands on it
 *  (EXTENSION_3D base.built), the clay pick before any extension and while Design Brief > Building is set up (outline,
 *  cores, supports; base.editing, SITE_3D's pick). */
export function baseOf(a: { extension: boolean; editing: boolean; dark: boolean }): Site3DState {
  const B = EXTENSION_3D[a.dark ? "dark" : "light"].base;
  return a.extension && !a.editing ? B.built : B.editing;
}
