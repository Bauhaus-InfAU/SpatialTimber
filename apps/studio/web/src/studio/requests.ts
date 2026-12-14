// The switches of the architect's requests to the rebuilt studio (apps/studio/REQUESTS.md; decision H21). Each request that
// changes behaviour has one, on by default, so the side-by-side proof at the switch-over can compare this studio with
// version 53 without it. A switch is turned off in the page's address (`?q1=off`), or for this browser in its storage
// (`localStorage["stc.request.q1"] = "off"`); the address wins. Read once when the page loads.
//
// Q1 (T033, 2026-12-10): place again from the settings in every layer of the Building tab (Supports too); leaving
// a layer releases its selection and the keyboard focus that showed it highlighted; a second click on the open layer's
// section leaves it; the walls between apartments drag on the plan in Apartments and Walls (rooms follow, saved as a new
// floor plan), a click on them still selects the apartment (H350).

export type RequestId = "q1";
export const REQUESTS: readonly RequestId[] = ["q1"];

type Store = Pick<Storage, "getItem"> | null;
const OFF = new Set(["off", "0", "false", "no"]);
const ON = new Set(["on", "1", "true", "yes"]);

/** Whether a request's switch is on: the address's `?<id>=off|on` first, then the storage's `stc.request.<id>`; on when
 *  neither says. */
export function requestOn(id: RequestId, search: string, store: Store): boolean {
  const q = new URLSearchParams(search).get(id);
  if (q !== null) {
    const v = q.trim().toLowerCase();
    if (OFF.has(v)) return false;
    if (ON.has(v)) return true;
  }
  try {
    const s = store?.getItem(`stc.request.${id}`);
    if (s && OFF.has(s.trim().toLowerCase())) return false;
  } catch {
    /* a storage that refuses reads as on */
  }
  return true;
}

function readAll(): Record<RequestId, boolean> {
  const w = typeof window !== "undefined" ? window : null;
  let store: Store = null;
  try {
    store = w?.localStorage ?? null;
  } catch {
    store = null;
  }
  const search = w?.location?.search ?? "";
  return Object.fromEntries(REQUESTS.map((id) => [id, requestOn(id, search, store)])) as Record<RequestId, boolean>;
}

/** The switches as this page read them (outside a browser, as in the tests: all on). */
export const REQUEST_ON: Readonly<Record<RequestId, boolean>> = readAll();
