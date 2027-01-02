// The one address search (IN100, IN118, IN120; H355) stands in the Building tab of the Design Brief, the 3D scene that
// flies to the address and lets the building be picked is loaded on demand (site/SiteScene.tsx, React.lazy). This bus
// carries an address chosen in the tab to the scene: the tab posts it, the scene takes it as soon as it shows the city
// in 3D in search mode (an address chosen while the view still turns waits for it). It also carries "focus the search"
// from the canvas's "Find another building" to the tab's field, and the tab's "Set in 3D" (the cutting plane) to the scene. No React and no three.js here.
import type { Address } from "./addresses";
import type { CityId } from "./sites";

type Listener = () => void;

let pending: Address | null = null;
const chooseListeners = new Set<Listener>();
const focusListeners = new Set<Listener>();

/** An address chosen in the tab: kept until the scene takes it (`take`). */
export function postAddress(a: Address): void {
  pending = a;
  for (const f of chooseListeners) f();
}

/** The address waiting for the scene of `city`, taken once (null when none, or when it lies in another city: it waits for
 *  that city's scene). */
export function takeAddress(city: CityId): Address | null {
  if (!hasAddress(city)) return null;
  const a = pending;
  pending = null;
  return a;
}

/** Whether an address waits for the scene of `city`. */
export const hasAddress = (city: CityId): boolean => pending !== null && (pending.city ?? "berlin") === city;

/** A city chosen in the tab with no building picked there: its scene opens at the city's home, wherever the view stood in
 *  it before (site/SiteScene.tsx keeps one orbit per city). */
let home: CityId | null = null;
export function postHome(city: CityId): void {
  home = city;
}
/** Whether `city` was chosen so, taken once. */
export function takeHome(city: CityId): boolean {
  if (home !== city) return false;
  home = null;
  return true;
}

/** The scene listens for a new address. Returns the unsubscribe. */
export function onAddress(f: Listener): () => void {
  chooseListeners.add(f);
  return () => { chooseListeners.delete(f); };
}

/** The Building tab's "Set in 3D" (the cutting plane, 2026-12-15): the scene selects the building in use with its plane
 *  as soon as it shows the city in 3D in search mode (as an address waits for it). */
let recut = false;
export function postRecut(): void {
  recut = true;
  for (const f of chooseListeners) f();
}
/** Whether "Set in 3D" waits for the scene. */
export const hasRecut = (): boolean => recut;
/** "Set in 3D" taken once. */
export function takeRecut(): boolean {
  const r = recut;
  recut = false;
  return r;
}

/** "Find another building" on the canvas: the tab's field takes the focus. */
export function focusSearch(): void {
  for (const f of focusListeners) f();
}

/** The tab's field listens for the focus request. Returns the unsubscribe. */
export function onFocusSearch(f: Listener): () => void {
  focusListeners.add(f);
  return () => { focusListeners.delete(f); };
}
