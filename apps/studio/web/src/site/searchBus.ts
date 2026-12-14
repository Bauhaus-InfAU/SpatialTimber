// The one address search (IN100, IN118, IN120; H355) stands in the Building tab of the Design Brief, the 3D scene that
// flies to the address and lets the building be picked is loaded on demand (site/SiteScene.tsx, React.lazy). This bus
// carries an address chosen in the tab to the scene: the tab posts it, the scene takes it as soon as it shows the city
// in 3D in search mode (an address chosen while the view still turns waits for it). It also carries "focus the search"
// from the canvas's "Find another building" to the tab's field. No React and no three.js here.
import type { Address } from "./addresses";

type Listener = () => void;

let pending: Address | null = null;
const chooseListeners = new Set<Listener>();
const focusListeners = new Set<Listener>();

/** An address chosen in the tab: kept until the scene takes it (`take`). */
export function postAddress(a: Address): void {
  pending = a;
  for (const f of chooseListeners) f();
}

/** The address waiting for the scene, taken once (null when none). */
export function takeAddress(): Address | null {
  const a = pending;
  pending = null;
  return a;
}

/** Whether an address waits for the scene. */
export const hasAddress = (): boolean => pending !== null;

/** The scene listens for a new address. Returns the unsubscribe. */
export function onAddress(f: Listener): () => void {
  chooseListeners.add(f);
  return () => { chooseListeners.delete(f); };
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
