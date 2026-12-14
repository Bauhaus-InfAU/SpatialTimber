// The theme of the page (IN79, H288): dark by default, light as the alternative, one switch in the top line's settings,
// remembered per browser (localStorage; a browser that refuses storage gets the default every time). The theme is the
// attribute `data-theme` on <html>, which the stylesheet's tokens read (styles/theme.css). The key is storage.ts's (a
// browser that still holds the theme under the old name keeps it). No React here.

import { readKey, THEME_KEY } from "./storage";

export type Theme = "dark" | "light";
export const DEFAULT_THEME: Theme = "dark";
export { THEME_KEY } from "./storage";

/** A stored value as a theme: anything but "light" or "dark" is the default. */
export const parseTheme = (v: unknown): Theme => (v === "light" || v === "dark" ? v : DEFAULT_THEME);

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The theme this browser keeps. */
export function readTheme(s: Store | null = store()): Theme {
  try {
    return parseTheme(readKey(THEME_KEY, s));
  } catch {
    return DEFAULT_THEME;
  }
}

/** Keeps the theme in this browser (silently not, where storage is refused). */
export function keepTheme(t: Theme, s: Store | null = store()): void {
  try {
    s?.setItem(THEME_KEY, t);
  } catch {
    /* a private window or blocked storage: the theme holds for this visit */
  }
}

/** Puts the theme on the page. */
export function applyTheme(t: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", t);
  document.documentElement.style.colorScheme = t;
  document.documentElement.style.background = "";   // the first paint's colour (index.html) gives way to the tokens
}
