// The engine in a Web Worker: one request in, one answer out, so the page stays smooth while a wall is dragged.
// `rules` are the Furnishing rules panel's own (library, placement order, fallbacks, weights), passed to the engine's
// furnish(request, rules) for this request only; else the pinned ones. A message with `defaults` asks for the pinned rules, one with `check` the engine's checkPlacement for a piece placed by hand.
// the browser build of the engine from the hub's runtime copy (engines/furnisher, decision H14), not a copy in this app
import { checkPlacement, defaults, furnish } from "../../../../../engines/furnisher/furnisher-engine.browser.mjs";
self.onmessage = (e: MessageEvent<{ id: number; req?: unknown; rules?: Parameters<typeof furnish>[1]; defaults?: boolean; check?: Parameters<typeof checkPlacement>[0] }>) => {
  if (e.data.check) { let out: unknown; try { out = checkPlacement(e.data.check); } catch (err) { out = { ok: false, violations: [], error: String(err) }; } (self as unknown as Worker).postMessage({ id: e.data.id, out, ms: 0 }); return; }
  if (e.data.defaults) { (self as unknown as Worker).postMessage({ id: e.data.id, out: defaults(), ms: 0 }); return; }
  const t = performance.now();
  let out: unknown;
  try { out = furnish(e.data.req, e.data.rules); } catch (err) { out = { error: err instanceof Error ? err.message : String(err), rooms: [] }; }
  (self as unknown as Worker).postMessage({ id: e.data.id, out, ms: performance.now() - t });
};
