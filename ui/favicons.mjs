// The tab icons of the launcher and the six apps: a dark rounded tile, the app's pictogram as a 1 px line and a faint
// rim in the app's colour. One source: appConfig injects the icon
// into every app's page, scripts write the files in src/assets/favicon/. Pictograms drawn on a 16 px grid, set at
// 10 px inside the 16 px tile.

/** The line of each icon (an svg path, drawn with round caps and joins, no fill). */
export const FAVICON_PATHS = {
  // a house: the home of the ensemble
  home: "M2.5 7.25 L8 2.5 L13.5 7.25 V13.5 H2.5 Z",
  // an open sheet with a pencil writing on it (pen and paper, still read at 16 px)
  studio: "M2.5 2.5 H8.5 M2.5 2.5 V13.5 H13.5 V8 M6 10 L6.5 7.75 L12 2.25 L13.75 4 L8.25 9.5 Z",
  // a pool of designs: four plans
  archive: "M2.5 2.5 H7 V7 H2.5 Z M9 2.5 H13.5 V7 H9 Z M2.5 9 H7 V13.5 H2.5 Z M9 9 H13.5 V13.5 H9 Z",
  // a floor split into apartments
  mix: "M1.75 4.5 H14.25 V11.5 H1.75 Z M6 4.5 V11.5 M10.5 4.5 V11.5",
  // a plan with rooms and a door
  layout: "M2.5 2.5 H13.5 V13.5 H2.5 Z M2.5 8.5 H6 M8.5 8.5 H13.5 M8.5 2.5 V8.5",
  // a chair from the side
  furnisher: "M4 2.25 L5 9 V13.75 M5 9 H12 V13.75",
  // a beam on two pinned supports, bending under a load
  structure: "M2.5 7.5 Q8 12.5 13.5 7.5 M2.5 7.5 L1 10.5 H4 Z M13.5 7.5 L12 10.5 H15 Z M8 1.75 V6.25 M6.5 4.75 L8 6.25 L9.5 4.75",
};

/** Direction E's line shades (ink on a light browser, near-white on a dark one), kept for the line-only drawing. */
export const FAVICON_INK = { light: "#141413", dark: "#F4F1EA" };

/** Each app's colour on the dark tile: the palette's colours in lighter shades, so a 1 px line holds. */
export const FAVICON_COLOURS = { home: "#F4F1EA", studio: "#E8916F", archive: "#8DB6E0", mix: "#E6C86E", layout: "#A3B98A", furnisher: "#F0D2C2", structure: "#E07A5C" };

/** The tile under every icon. */
export const FAVICON_TILE = "#1E1D1B";

/** The port each app listens on (project.ts APPS, the launcher 8760): appConfig finds the app's icon by it. */
export const FAVICON_PORTS = { 8760: "home", 8765: "studio", 8771: "archive", 8772: "mix", 8773: "layout", 8774: "furnisher", 8775: "structure" };

/** The icon as an SVG file: the dark tile holds on a light and on a dark browser alike. */
export function faviconSvg(app) {
  const d = FAVICON_PATHS[app], c = FAVICON_COLOURS[app];
  if (!d) throw new Error(`no favicon for ${app}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4.5" fill="${FAVICON_TILE}"/><rect x=".5" y=".5" width="15" height="15" rx="4" fill="none" stroke="${c}" stroke-opacity=".35"/><g transform="translate(3 3) scale(0.625)"><path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

/** The icon as a data URL, for a <link rel="icon">. */
export function faviconDataUrl(app) {
  return "data:image/svg+xml," + encodeURIComponent(faviconSvg(app));
}
