// "n of m interiors meet it" per criterion (H294): the server's `criteria_met` (apps/studio/server/src/stc_studio/perf.py) for
// the subdivision in use, asked again whenever the designs in use or the brief change; the criteria rows of the Design
// Brief show it (ui/DesignBrief.tsx `metBy`, ui/BriefPanel.tsx `ItemRow`). A server without the route: nothing shown.
import { useEffect, useState } from "react";
import { call } from "../api";
import type { MetBy } from "./DesignBrief";

/** The answer read as the rows want it; null for anything else or when no interior is in use. */
export function metByOf(a: unknown): MetBy | null {
  if (!a || typeof a !== "object") return null;
  const x = a as { counted?: unknown; lines?: unknown };
  if (typeof x.counted !== "number" || !x.lines || typeof x.lines !== "object") return null;
  const lines: MetBy["lines"] = {};
  for (const [id, v] of Object.entries(x.lines as Record<string, unknown>)) {
    const e = v as { met?: unknown; of?: unknown };
    if (typeof e?.met === "number" && typeof e?.of === "number") lines[id] = { met: e.met, of: e.of };
  }
  return x.counted > 0 ? { counted: x.counted, lines } : null;
}

export function useMetBy(folder: string | null, subdivision: string | null, stamp: string): MetBy | null {
  const [metBy, setMetBy] = useState<MetBy | null>(null);
  useEffect(() => {
    if (!folder || !subdivision) {
      setMetBy(null);
      return;
    }
    let alive = true;
    call<unknown>("criteria_met", { folder, subdivision })
      .then((a) => alive && setMetBy(metByOf(a)))
      .catch(() => alive && setMetBy(null));
    return () => {
      alive = false;
    };
  }, [folder, subdivision, stamp]);
  return metBy;
}
