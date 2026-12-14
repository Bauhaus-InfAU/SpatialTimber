// The settings of the studio in the page (AP31 layer 1, EXTEND.md 1.4; H087): loaded once from the route `settings`,
// again when a poll brings another `settings_rev` (chat_state every second during a turn and every 4 s otherwise, so
// within a second of a turn's end where the architect talks and within 4 s in any other open project); where no poll brings a
// revision (the building stage, the try-out page) the route itself is asked every 4 s. The values are given to the
// page through SettingsContext and read where they are used (studio/settings.ts). A failed load keeps the values in use.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { call } from "../api";
import { DEFAULT_SETTINGS, sameSettings, setSettingsNow, settingsNow, settingsOf } from "../studio/settings";
import type { Settings } from "../studio/settings";

export const SettingsContext = createContext<Settings>(DEFAULT_SETTINGS);

/** The settings in use (every component that draws or names with them reads them here). */
export const useSettings = (): Settings => useContext(SettingsContext);

const IDLE_MS = 4000;

/** Load the settings and keep them current: `rev` is the revision a poll brought (chat_state's or info's
 *  `settings_rev`); undefined when no poll brings one, then the route is asked every 4 s. */
export function useSettingsLoad(rev?: number | null): { settings: Settings; reload: () => Promise<void> } {
  const [settings, setSettings] = useState<Settings>(settingsNow);
  const cur = useRef(settings);
  const busy = useRef(false);
  const asked = useRef<number | null>(null);

  const reload = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = settingsOf(await call<unknown>("settings"));
      if (next.bad.length) console.warn(`settings: ${next.bad.join("; ")}`);
      if (next.rev !== cur.current.rev || !sameSettings(next, cur.current)) {
        cur.current = next;
        setSettingsNow(next);
        setSettings(next);
      }
    } catch {
      // an older server without the route, or the server away for a moment: the values in use stay
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (typeof rev !== "number" || rev === settings.rev || asked.current === rev) return;
    asked.current = rev;
    void reload();
  }, [rev, settings.rev, reload]);
  useEffect(() => {
    if (rev !== undefined) return;
    const t = setInterval(() => void reload(), IDLE_MS);
    return () => clearInterval(t);
  }, [rev, reload]);

  return { settings, reload };
}

/** Undo a change of the settings (route `settings_undo`, EXTEND.md 1.5): a new change that puts its values back. */
export const undoSettings = (id: string) => call<unknown>("settings_undo", { id });
