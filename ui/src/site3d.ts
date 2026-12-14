// The site's 3D states as JS values (three.js takes colours, not CSS variables): the building picked in the city, and a
// picked building that cannot be used (the Design Studio's selection, variant A "Muted and hatched"). `pick` keeps the
// studio's values as they are; `unavailable` is a warm grey from the ui's greys with a darker 45 degree hatch on the
// roof, as the plan's "not available" hatch (in the dark theme a step lighter, so it shows on a dark roof). The city's
// own buildings and trees stay the studio's styles.

export type Site3DState = {
  /** walls */
  wall: string;
  /** roofs */
  roof: string;
  /** edges */
  edge: string;
};
export type Site3DTheme = {
  /** the picked building, usable: the clay pick */
  pick: Site3DState & {
    /** the lines drawn on its roof (dimensions, outline), the studio's clay */
    line: string;
  };
  /** a picked building that cannot be used: warm grey, a fine darker hatch on its roof */
  unavailable: Site3DState & {
    /** the hatch's lines */
    hatch: string;
  };
};

/** The site's 3D states in each theme, sRGB hex. */
export const SITE_3D: { dark: Site3DTheme; light: Site3DTheme; hatch: { angleDeg: number; pitch: number; width: number } } = {
  dark: {
    pick: { wall: "#C7704F", roof: "#F0A88E", edge: "#2B1A12", line: "#D97757" },
    // just above the dark city (look A: walls #2B2A26, roofs #3B3934) so it falls back with it rather than standing out;
    // on a dark roof the hatch is a step lighter than the roof, the edges the city's light edge muted
    unavailable: { wall: "#34322E", roof: "#46433D", edge: "#8F8B80", hatch: "#625E56" },
  },
  light: {
    pick: { wall: "#C7704F", roof: "#F0A88E", edge: "#2B1A12", line: "#D97757" },
    // --st-gray-2 walls, --st-mute-2 roof, ink edges; the hatch --st-gray
    unavailable: { wall: "#A8A498", roof: "#C2C0B6", edge: "#2B2A26", hatch: "#6F6C63" },
  },
  /** The roof hatch, metres on the roof: a line every `pitch` across the lines, `width` wide, at `angleDeg` to the
   *  plan's x axis. */
  hatch: { angleDeg: 45, pitch: 2, width: 0.4 },
};
