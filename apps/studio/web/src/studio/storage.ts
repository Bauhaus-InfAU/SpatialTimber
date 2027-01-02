// The keys this page keeps in the browser's storage (localStorage) under the studio's name, and the one way to read
// them (rebuild R7). Before R7 the studio was called "studio-next" and its keys carried that name
// (`stc.studio-next.theme`, `stc.studio-next.panel.<id>`, `stc.studio-next.look3d`, `stc-studio-next:last-project`):
// a read of a key this browser does not hold yet takes the old key's value over (written under the new key, the old
// one left as it was), so the theme, the panels, the 3D look and the last project survive the rename. No React here.

export const THEME_KEY = "stc.studio.theme";
export const LOOK3D_KEY = "stc.studio.look3d";
export const LAST_PROJECT_KEY = "stc-studio:last-project";
/** the open chat window's size and the fold of the tasks in it (studio/talkWindow.ts) */
export const TALK_WINDOW_KEY = "stc.studio.chat-window";
export const panelKey = (id: string) => `stc.studio.panel.${id}`;

export type KeyStore = { getItem(k: string): string | null; setItem(k: string, v: string): void } | null;

/** The key a value had before rebuild R7, or null for a key that had no other name. */
export function oldKeyOf(key: string): string | null {
  if (key.startsWith("stc.studio.")) return `stc.studio-next.${key.slice("stc.studio.".length)}`;
  if (key.startsWith("stc-studio:")) return `stc-studio-next:${key.slice("stc-studio:".length)}`;
  return null;
}

/** The browser's storage, or null where there is none or it is refused. */
export function browserStorage(): KeyStore {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The value under `key`; when the store holds none, the value of the key's old name, taken over under the new key. */
export function readKey(key: string, s: KeyStore = browserStorage()): string | null {
  if (!s) return null;
  let v: string | null = null;
  try {
    v = s.getItem(key);
  } catch {
    return null;
  }
  if (v !== null) return v;
  const old = oldKeyOf(key);
  let o: string | null = null;
  try {
    o = old ? s.getItem(old) : null;
  } catch {
    return null;
  }
  if (o === null) return null;
  try {
    s.setItem(key, o);
  } catch {
    /* storage refused: the old value holds for this visit */
  }
  return o;
}
