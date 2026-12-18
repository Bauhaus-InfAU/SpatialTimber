// Resolve hook of dedupe.mjs: a bare import of react, react-dom or polygon-clipping is resolved as if it came from
// apps/studio/web/package.json, whichever file imports it (her copy lives in studio/vendor, outside this package).
const HERE = new URL("../../package.json", import.meta.url).href;
const NAMES = /^(react|react-dom|polygon-clipping)(\/.*)?$/;

// The shared look (@spatialtimber/ui, request Q4) from this checkout's own ui/ folder, as vite.config.ts aliases it; its
// pictures (svg) and style sheets mean nothing to the tests: a picture is its file's URL, a style sheet is empty.
const UI = new URL("../../../../../ui/src/", import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (NAMES.test(specifier)) return next(specifier, { ...context, parentURL: HERE });
  if (specifier === "@spatialtimber/ui") return next(UI + "index.ts", context);
  if (specifier === "@spatialtimber/ui/lang") return next(UI + "langEntry.ts", context);
  if (specifier === "@spatialtimber/ui/building/cores") return next(UI + "building/cores.ts", context);
  if (specifier.startsWith("@spatialtimber/ui/src/")) return next(UI + specifier.slice("@spatialtimber/ui/src/".length), context);
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith(UI) && url.endsWith(".svg")) return { format: "module", source: `export default ${JSON.stringify(url)};`, shortCircuit: true };
  if (url.startsWith(UI) && url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
  // the ui's .tsx is written for the automatic JSX runtime (its tsconfig); the studio's own files say so in a pragma
  if (url.startsWith(UI) && url.endsWith(".tsx")) {
    const r = await next(url, context);
    return { ...r, source: "/** @jsxRuntime automatic */\n" + String(r.source) };
  }
  return next(url, context);
}
